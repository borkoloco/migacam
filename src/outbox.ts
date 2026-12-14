// Cola de envíos en disco. Si se corta internet o WhatsApp, las fotos esperan acá
// y salen en orden cuando vuelve la conexión.

import { access, mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { errorMessage, log, sleep } from "./log.ts";

/** Error de "no hay conexión": no cuenta como intento fallido. */
export class NotConnectedError extends Error {}

export type Send = (photo: string, caption: string, to: string) => Promise<void>;
type Item = { photo: string; caption: string; to: string; created: number; attempts: number };

export const LATE_AFTER_MS = 5 * 60_000;
export const MAX_ATTEMPTS = 5;

let seq = 0;

export class Outbox {
  readonly dir: string;
  readonly failedDir: string;

  constructor(dir: string) {
    this.dir = dir;
    this.failedDir = join(dir, "fallidas");
  }

  async add(photo: string, caption: string, to: string): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const name = `${String(Date.now()).padStart(15, "0")}-${String(seq++ % 1e6).padStart(6, "0")}.json`;
    const item: Item = { photo, caption, to, created: Date.now(), attempts: 0 };
    await writeFile(join(this.dir, name), JSON.stringify(item));
  }

  async pending(): Promise<string[]> {
    try {
      return (await readdir(this.dir)).filter((f) => f.endsWith(".json")).sort().map((f) => join(this.dir, f));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
  }

  /** Manda del más viejo al más nuevo. Corta al primer error, para respetar el orden. */
  async flush(send: Send, { limit = 30, pauseMs = 0 }: { limit?: number; pauseMs?: number } = {}): Promise<number> {
    let sent = 0;
    for (const file of (await this.pending()).slice(0, limit)) {
      const item = JSON.parse(await readFile(file, "utf8")) as Item;
      if (!(await access(item.photo).then(() => true, () => false))) {
        log.warn(`la foto ${item.photo} ya no existe; se saca de la cola`);
        await unlink(file);
        continue;
      }
      const caption = Date.now() - item.created > LATE_AFTER_MS ? `${item.caption}\n(enviada con demora)` : item.caption;
      if (sent > 0 && pauseMs) await sleep(pauseMs);
      try {
        await send(item.photo, caption, item.to);
      } catch (e) {
        if (e instanceof NotConnectedError) {
          log.warn(`WhatsApp desconectado: ${(await this.pending()).length} envíos esperando en cola`);
          break;
        }
        item.attempts += 1;
        if (item.attempts >= MAX_ATTEMPTS) {
          log.error(`no se pudo enviar ${basename(item.photo)} después de ${MAX_ATTEMPTS} intentos (${errorMessage(e)}). Se mueve a fallidas/`);
          await mkdir(this.failedDir, { recursive: true });
          await rename(file, join(this.failedDir, basename(file)));
          continue;
        }
        await writeFile(file, JSON.stringify(item));
        log.warn(`no se pudo enviar ${basename(item.photo)} (${errorMessage(e)}); intento ${item.attempts}/${MAX_ATTEMPTS}`);
        break;
      }
      await unlink(file);
      sent++;
    }
    return sent;
  }
}
