// Carga y guarda config.yaml. Las credenciales pueden ir en .env y usarse en el yaml como ${VAR}.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { Document, parse, parseDocument } from "yaml";
import { z } from "zod";
import { ConfigSchema, DAYS, type RawConfig, type Source } from "./schema.ts";

export type { Source };

export class ConfigError extends Error {}

export type Schedule = { days: Set<number>; start: Temporal.PlainTime; end: Temporal.PlainTime };
export type Point = { id: string; label: string; source: Source };
export type SendMode = RawConfig["send"]["mode"];
export type Config = {
  intervalMinutes: number;
  timeZone: string;
  schedule: Schedule;
  sendMode: SendMode;
  storageDir: string;
  points: Point[];
  whatsapp: { destinations: string[]; sessionDir: string };
};

export function nowIn(cfg: Pick<Config, "timeZone">): Temporal.ZonedDateTime {
  return Temporal.Now.zonedDateTimeISO(cfg.timeZone);
}

/** dayOfWeek de Temporal: 1 = lunes … 7 = domingo. */
export function isActive(s: Schedule, now: Temporal.ZonedDateTime): boolean {
  const cmp = Temporal.PlainTime.compare;
  const t = now.toPlainTime();
  const wd = now.dayOfWeek;
  const order = cmp(s.start, s.end);
  if (order === 0) return s.days.has(wd); // todo el día
  if (order < 0) return s.days.has(wd) && cmp(t, s.start) >= 0 && cmp(t, s.end) < 0;
  // El turno cruza la medianoche: lo de después de las 00:00 es del día anterior.
  if (cmp(t, s.start) >= 0) return s.days.has(wd);
  if (cmp(t, s.end) < 0) return s.days.has(wd === 1 ? 7 : wd - 1);
  return false;
}

function expandEnv(value: unknown, env: NodeJS.ProcessEnv): unknown {
  if (typeof value === "string") {
    return value.replace(/\$\{(\w+)\}/g, (_, name: string) => {
      const v = env[name];
      if (v === undefined) throw new ConfigError(`falta la variable ${name} en .env`);
      return v;
    });
  }
  if (Array.isArray(value)) return value.map((v) => expandEnv(v, env));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expandEnv(v, env)]));
  }
  return value;
}

export const toJid = (d: string) => (d.endsWith("@g.us") ? d : `${d}@s.whatsapp.net`);

/** Valida el config tal como está escrito. Devuelve la versión normalizada (con valores por defecto). */
export function validateRaw(input: unknown): RawConfig {
  const parsed = ConfigSchema.safeParse(input ?? {});
  if (!parsed.success) throw new ConfigError(z.prettifyError(parsed.error));
  const ids = parsed.data.points.map((p) => p.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) throw new ConfigError(`id repetido: ${dup}`);
  if (parsed.data.timezone) {
    try {
      Temporal.Now.zonedDateTimeISO(parsed.data.timezone);
    } catch {
      throw new ConfigError(`zona horaria inválida: ${parsed.data.timezone}`);
    }
  }
  return parsed.data;
}

export function buildConfig(raw: RawConfig, env: NodeJS.ProcessEnv = process.env): Config {
  const points = expandEnv(raw.points, env) as RawConfig["points"];
  return {
    intervalMinutes: raw.interval_minutes,
    timeZone: raw.timezone || Temporal.Now.timeZoneId(),
    schedule: {
      days: new Set(raw.schedule.days.map((d) => DAYS.indexOf(d) + 1)),
      start: Temporal.PlainTime.from(raw.schedule.start),
      end: Temporal.PlainTime.from(raw.schedule.end),
    },
    sendMode: raw.send.mode,
    storageDir: raw.storage_dir,
    points: points.map((p) => ({ id: p.id, label: p.label ?? p.id, source: p.source })),
    whatsapp: {
      destinations: raw.whatsapp.destinos.map(toJid),
      sessionDir: env.WHATSAPP_SESION_DIR || "whatsapp-sesion",
    },
  };
}

export function readRaw(path: string): RawConfig {
  if (!existsSync(path)) throw new ConfigError(`no existe ${path}`);
  return validateRaw(parse(readFileSync(path, "utf8")));
}

export function loadConfig(path = "config.yaml", env: NodeJS.ProcessEnv = process.env): Config {
  return buildConfig(readRaw(path), env);
}

/** config.yaml en memoria, para leerlo y cambiarlo desde el panel sin reiniciar. */
export class ConfigStore {
  readonly path: string;
  private readonly env: NodeJS.ProcessEnv;
  raw: RawConfig;
  current: Config;

  constructor(path: string, env: NodeJS.ProcessEnv = process.env) {
    this.path = path;
    this.env = env;
    this.raw = readRaw(path);
    this.current = buildConfig(this.raw, env);
  }

  /** Valida y guarda. Si algo está mal, tira ConfigError y no toca nada. */
  save(input: unknown): void {
    const raw = validateRaw(input);
    const cfg = buildConfig(raw, this.env); // también valida que existan las ${VAR}
    // Se edita el documento existente para no perder los comentarios de arriba.
    const doc = existsSync(this.path) ? parseDocument(readFileSync(this.path, "utf8")) : new Document({});
    for (const [key, value] of Object.entries(raw)) doc.set(key, value);
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, doc.toString());
    renameSync(tmp, this.path);
    this.raw = raw;
    this.current = cfg;
  }
}
