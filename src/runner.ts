// Un ciclo: sacar todas las fotos, guardarlas, sellarlas, encolarlas y mandarlas.

import { mkdir, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { CaptureError, capture, maskSecrets } from "./capture.ts";
import { type Config, isActive, nowIn } from "./config.ts";
import { collage, hhmm, noSignal, stamp, stampText } from "./imaging.ts";
import { errorMessage, log } from "./log.ts";
import { Outbox, type Send } from "./outbox.ts";
import type { CycleResult, PointResult } from "./api-types.ts";

export const outboxFor = (cfg: Config) => new Outbox(join(cfg.storageDir, "_pendientes"));

/** Pausa entre mensajes, para no mandar en ráfaga. */
const humanPause = () => 1_500 + Math.random() * 1_500;

const pad = (n: number) => String(n).padStart(2, "0");

export type { CycleResult, PointResult };

export async function cycle(cfg: Config, send?: Send, { enqueue = true } = {}): Promise<CycleResult> {
  const now = nowIn(cfg);
  const dayDir = join(cfg.storageDir, now.toPlainDate().toString());
  await mkdir(dayDir, { recursive: true });
  const prefix = `${pad(now.hour)}-${pad(now.minute)}-${pad(now.second)}`;

  const captured = await Promise.all(
    cfg.points.map(async (point) => {
      try {
        return { point, img: await capture(point.source), err: undefined };
      } catch (e) {
        const err = e instanceof CaptureError ? e.message : maskSecrets(`${(e as Error).name}: ${errorMessage(e)}`);
        return { point, img: undefined, err };
      }
    }),
  );

  const files: string[] = [];
  const points: (PointResult & { img: Buffer })[] = [];
  for (const { point, img, err } of captured) {
    if (img) {
      // Original sin sello: es lo que va a analizar la IA más adelante.
      const raw = join(dayDir, `${prefix}_${point.id}.jpg`);
      await writeFile(raw, img);
      files.push(raw);
    } else {
      log.warn(`${point.label}: ${err}`);
    }
    const stamped = await stamp(img ?? (await noSignal(err ?? "error desconocido")), stampText(point.label, now));
    const path = join(dayDir, `${prefix}_${point.id}_enviada.jpg`);
    await writeFile(path, stamped);
    files.push(path);
    points.push({
      id: point.id,
      label: point.label,
      ok: Boolean(img),
      error: err,
      photo: relative(cfg.storageDir, path),
      img: stamped,
    });
  }

  const failed = points.filter((p) => !p.ok);
  log.info(`ciclo ${hhmm(now)}: ${points.length - failed.length}/${points.length} cámaras OK`);

  const destinations = cfg.whatsapp.destinations;
  if (enqueue && cfg.sendMode !== "none") {
    if (destinations.length === 0) log.warn("no hay destinos de WhatsApp configurados: las fotos se guardan pero no se mandan");
    const outbox = outboxFor(cfg);
    if (cfg.sendMode === "individual") {
      for (const p of points) {
        const caption = p.ok ? `${p.label} · ${hhmm(now)}` : `⚠️ ${p.label} · ${hhmm(now)} · sin imagen: ${p.error}`;
        for (const to of destinations) await outbox.add(join(cfg.storageDir, p.photo), caption, to);
      }
    } else {
      let caption = `MigaCam · ${hhmm(now)} · ${pad(now.day)}/${pad(now.month)}`;
      if (failed.length) caption += `\n⚠️ Sin imagen: ${failed.map((f) => f.label).join(", ")}`;
      const path = join(dayDir, `${prefix}_collage.jpg`);
      await writeFile(path, await collage(points.map((p) => p.img)));
      files.push(path);
      for (const to of destinations) await outbox.add(path, caption, to);
    }
    if (send) await flush(cfg, send);
  }

  return { at: now.toString(), points: points.map(({ img: _img, ...p }) => p), files };
}

export async function flush(cfg: Config, send: Send): Promise<void> {
  const n = await outboxFor(cfg).flush(send, { pauseMs: humanPause() });
  if (n) log.info(`enviadas ${n}`);
}

/** Próximo múltiplo de `intervalMin` contado desde la medianoche (14:00, 14:10, …). */
export function nextTick(now: Temporal.ZonedDateTime, intervalMin: number): Temporal.ZonedDateTime {
  const t = now.toPlainTime();
  const elapsed = t.hour * 3600 + t.minute * 60 + t.second + t.millisecond / 1000;
  const step = intervalMin * 60;
  const target = (Math.floor(elapsed / step) + 1) * step;
  if (target >= 86_400) return now.add({ days: 1 }).startOfDay();
  const time = new Temporal.PlainTime(Math.floor(target / 3600), Math.floor((target % 3600) / 60), target % 60);
  return now.withPlainTime(time);
}

/** Próximo disparo que cae dentro del horario de producción (busca hasta 8 días). */
export function nextActiveTick(cfg: Config, from: Temporal.ZonedDateTime): Temporal.ZonedDateTime | undefined {
  let t = from;
  const limit = from.add({ days: 8 });
  while (Temporal.ZonedDateTime.compare(t, limit) < 0) {
    t = nextTick(t, cfg.intervalMinutes);
    if (isActive(cfg.schedule, t)) return t;
  }
  return undefined;
}

/** El loop que corre todo el día. Toma la configuración de `getConfig` en cada vuelta. */
export class Runner {
  private readonly getConfig: () => Config;
  private readonly send: Send | undefined;
  private wake: (() => void) | undefined;
  private running: Promise<CycleResult> | undefined;
  last: CycleResult | undefined;
  nextAt: Temporal.ZonedDateTime | undefined;

  constructor(getConfig: () => Config, send?: Send) {
    this.getConfig = getConfig;
    this.send = send;
  }

  get busy(): boolean {
    return this.running !== undefined;
  }

  /** Saca las fotos ahora. Si ya hay un ciclo en marcha, espera ese. */
  async runNow({ enqueue = true } = {}): Promise<CycleResult> {
    if (this.running) return this.running;
    this.running = cycle(this.getConfig(), this.send, { enqueue });
    try {
      this.last = await this.running;
      return this.last;
    } finally {
      this.running = undefined;
    }
  }

  /** La configuración cambió: recalcular la próxima foto. */
  reschedule(): void {
    this.wake?.();
  }

  async loop(): Promise<never> {
    for (;;) {
      const cfg = this.getConfig();
      const now = nowIn(cfg);
      this.nextAt = nextActiveTick(cfg, now);
      const tick = nextTick(now, cfg.intervalMinutes);
      const woken = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), Math.max(0, tick.epochMilliseconds - Date.now()));
        this.wake = () => {
          clearTimeout(timer);
          resolve(true);
        };
      });
      this.wake = undefined;
      if (woken) continue;
      try {
        const current = this.getConfig();
        if (isActive(current.schedule, tick)) await this.runNow();
        else if (this.send && current.sendMode !== "none") await flush(current, this.send); // sale lo pendiente
      } catch (e) {
        log.error(`error en el ciclo; sigo con el próximo: ${errorMessage(e)}`);
      }
    }
  }
}
