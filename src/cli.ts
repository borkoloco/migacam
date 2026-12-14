// node src/cli.ts <comando>
//   run        el programa completo: fotos cada X minutos + WhatsApp + panel web
//   once       un ciclo ahora, sin mirar el horario (--no-send: guardar sin mandar)
//   vincular   vincular WhatsApp desde la terminal (QR, o --telefono 549... para código)
//   grupos     listar los grupos del número vinculado

import { copyFileSync, existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { parseArgs } from "node:util";
import qrcode from "qrcode-terminal";
import { type Config, ConfigError, ConfigStore, loadConfig } from "./config.ts";
import { errorMessage, log } from "./log.ts";
import { cycle, flush, Runner } from "./runner.ts";
import { startPanel } from "./server.ts";
import { isLinked, WhatsApp } from "./whatsapp.ts";

const CONNECT_TIMEOUT_MS = 60_000;

async function connect(cfg: Config): Promise<WhatsApp | undefined> {
  if (!(await isLinked(cfg.whatsapp.sessionDir))) {
    log.error("WhatsApp no está vinculado. Vincularlo desde el panel (npm start) o con: npm run vincular");
    return undefined;
  }
  const wa = new WhatsApp({ sessionDir: cfg.whatsapp.sessionDir });
  await wa.start();
  if (!(await wa.waitOpen(CONNECT_TIMEOUT_MS))) log.warn("WhatsApp todavía no conectó; lo que haya que mandar queda en cola");
  return wa;
}

function printGroups(wa: WhatsApp) {
  const groups = wa.listGroups();
  if (!groups.length) console.log("  (ninguno: agregar este número a un grupo y volver a probar)");
  for (const g of groups) console.log(`  ${g.id}\t${g.subject} (${g.size} personas)`);
}

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c", default: "config.yaml" },
      "no-send": { type: "boolean", default: false },
      telefono: { type: "string" },
      nuevo: { type: "boolean", default: false },
    },
  });
  if (existsSync(".env")) process.loadEnvFile(".env");

  // La primera vez, config.yaml se crea a partir del ejemplo.
  if (values.config === "config.yaml" && !existsSync("config.yaml") && existsSync("config.example.yaml")) {
    copyFileSync("config.example.yaml", "config.yaml");
    log.info("se creó config.yaml a partir de config.example.yaml");
  }

  const cmd = positionals[0];
  try {
    switch (cmd) {
      case "run": {
        const store = new ConfigStore(values.config);
        const cfg = store.current;
        const wa = new WhatsApp({ sessionDir: cfg.whatsapp.sessionDir });
        await wa.start();
        const runner = new Runner(() => store.current, (p, c, to) => wa.sendImage(p, c, to));
        startPanel({ store, runner, wa, password: process.env.PANEL_CLAVE || undefined }, Number(process.env.PANEL_PUERTO) || 8080);
        for (const sig of ["SIGINT", "SIGTERM"] as const) {
          process.on(sig, () => void wa.stop().finally(() => process.exit(0)));
        }
        log.info(
          `MigaCam: ${cfg.points.length} puntos, cada ${cfg.intervalMinutes} min, modo ${cfg.sendMode}, ` +
            `zona ${cfg.timeZone}, ${cfg.whatsapp.destinations.length} destinos`,
        );
        await runner.loop();
        return 0;
      }

      case "once": {
        const cfg = loadConfig(values.config);
        const sends = cfg.sendMode !== "none" && cfg.whatsapp.destinations.length > 0 && !values["no-send"];
        const wa = sends ? await connect(cfg) : undefined;
        const result = await cycle(cfg, wa && ((p, c, to) => wa.sendImage(p, c, to)));
        for (const f of result.files) console.log(f);
        await wa?.stop();
        return 0;
      }

      case "vincular": {
        const cfg = loadConfig(values.config);
        const dir = cfg.whatsapp.sessionDir;
        if (await isLinked(dir)) {
          if (!values.nuevo) {
            console.log("Ya hay un número vinculado. Para vincular otro: npm run vincular -- --nuevo");
            return 0;
          }
          await rm(dir, { recursive: true, force: true });
        }
        console.log(
          values.telefono
            ? "En el celular: WhatsApp > Dispositivos vinculados > Vincular con número de teléfono, e ingresar el código."
            : "En el celular: WhatsApp > Dispositivos vinculados > Vincular dispositivo, y escanear el QR.",
        );
        const wa = new WhatsApp({
          sessionDir: dir,
          pairingPhone: values.telefono?.replace(/\D/g, ""),
          onQr: (qr) => qrcode.generate(qr, { small: true }),
        });
        await wa.start();
        const ok = await wa.waitOpen(3 * 60_000);
        if (ok) {
          console.log("\nVinculado. Grupos de este número:");
          printGroups(wa);
        } else {
          console.error("No se completó la vinculación.");
        }
        await wa.stop();
        return ok ? 0 : 1;
      }

      case "grupos": {
        const wa = await connect(loadConfig(values.config));
        if (!wa?.connected) {
          await wa?.stop();
          return 1;
        }
        printGroups(wa);
        await wa.stop();
        return 0;
      }

      case "enviar-pendientes": {
        const cfg = loadConfig(values.config);
        const wa = await connect(cfg);
        if (wa?.connected) await flush(cfg, (p, c, to) => wa.sendImage(p, c, to));
        await wa?.stop();
        return 0;
      }

      default:
        console.error("Uso: node src/cli.ts <run|once [--no-send]|vincular [--telefono N] [--nuevo]|grupos|enviar-pendientes> [-c config.yaml]");
        return 2;
    }
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    console.error(`Error de configuración: ${e.message}`);
    return 2;
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    log.error(errorMessage(e));
    process.exit(1);
  },
);
