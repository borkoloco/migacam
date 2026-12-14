// Panel web: API + la interfaz (web/dist) + las fotos. Se protege con usuario "admin" y PANEL_CLAVE.

import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { basicAuth } from "hono/basic-auth";
import { HTTPException } from "hono/http-exception";
import QRCode from "qrcode";
import { ConfigError, type ConfigStore, isActive, nowIn } from "./config.ts";
import { errorMessage, log } from "./log.ts";
import { outboxFor, type Runner } from "./runner.ts";
import type { WhatsApp } from "./whatsapp.ts";
import type { EstadoResponse, WhatsAppResponse } from "./api-types.ts";

export type { EstadoResponse, WhatsAppResponse };

export type PanelDeps = {
  store: ConfigStore;
  runner: Runner;
  wa: WhatsApp | undefined;
  password: string | undefined;
  webDir?: string;
};

export const WEB_DIR = resolve(import.meta.dirname, "..", "web", "dist");

export function createApp({ store, runner, wa, password, webDir = WEB_DIR }: PanelDeps): Hono {
  const app = new Hono();

  if (password) app.use("*", basicAuth({ username: "admin", password, realm: "MigaCam" }));

  app.onError((e, c) => {
    if (e instanceof HTTPException) return e.getResponse(); // ej. 401 de la clave
    if (e instanceof ConfigError) return c.json({ error: e.message }, 400);
    log.error(`panel: ${errorMessage(e)}`);
    return c.json({ error: errorMessage(e) }, 500);
  });

  app.get("/api/estado", async (c) => {
    const cfg = store.current;
    const now = nowIn(cfg);
    const body: EstadoResponse = {
      ahora: now.toString(),
      zonaHoraria: cfg.timeZone,
      enHorario: isActive(cfg.schedule, now),
      proximaFoto: runner.nextAt?.toString() ?? null,
      sacandoFotos: runner.busy,
      enCola: (await outboxFor(cfg).pending()).length,
      whatsapp: { estado: wa?.state ?? "desactivado", numero: wa?.phone ?? null },
      ultimoCiclo: runner.last ?? null,
    };
    return c.json(body);
  });

  app.get("/api/config", (c) => c.json(store.raw));

  app.put("/api/config", async (c) => {
    store.save(await c.req.json());
    runner.reschedule();
    log.info("configuración actualizada desde el panel");
    return c.json(store.raw);
  });

  // Sacar fotos ahora. ?enviar=0 para probar las cámaras sin mandar nada.
  app.post("/api/sacar-fotos", async (c) => {
    const result = await runner.runNow({ enqueue: c.req.query("enviar") !== "0" });
    return c.json(result);
  });

  app.get("/api/whatsapp", async (c) => {
    const body: WhatsAppResponse = {
      estado: wa?.state ?? "desactivado",
      numero: wa?.phone ?? null,
      qr: wa?.qr ? await QRCode.toDataURL(wa.qr, { margin: 1, width: 300 }) : null,
      grupos: wa?.listGroups() ?? [],
    };
    return c.json(body);
  });

  app.post("/api/whatsapp/grupos", async (c) => {
    await wa?.refreshGroups();
    return c.json(wa?.listGroups() ?? []);
  });

  app.post("/api/whatsapp/desvincular", async (c) => {
    await wa?.unlink();
    return c.json({ ok: true });
  });

  app.notFound((c) => (c.req.path.startsWith("/api/") ? c.json({ error: "no existe" }, 404) : c.text("No encontrado", 404)));

  // Fotos: /fotos/2026-12-14/14-30-00_horno_enviada.jpg
  mkdirSync(store.current.storageDir, { recursive: true });
  app.get(
    "/fotos/*",
    serveStatic({ root: store.current.storageDir, rewriteRequestPath: (p) => p.replace(/^\/fotos/, "") }),
  );

  // Interfaz (compilada con `npm run build`).
  if (existsSync(join(webDir, "index.html"))) {
    app.use("/*", serveStatic({ root: webDir }));
    app.get("*", serveStatic({ root: webDir, path: "index.html" }));
  } else {
    app.get("/", (c) => c.text("Falta compilar la interfaz: npm run build"));
  }

  return app;
}

export function startPanel(deps: PanelDeps, port: number): void {
  const hostname = deps.password ? "0.0.0.0" : "127.0.0.1";
  if (!deps.password) {
    log.warn("PANEL_CLAVE vacía en .env: el panel solo se abre desde este equipo (http://localhost). Para abrirlo desde la red, poner una clave.");
  }
  serve({ fetch: createApp(deps).fetch, port, hostname }, (info) => {
    log.info(`panel en http://${hostname === "0.0.0.0" ? "<ip-de-este-equipo>" : "localhost"}:${info.port} (usuario: admin)`);
  });
}
