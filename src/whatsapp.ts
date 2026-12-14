// Envío por WhatsApp con Baileys (no oficial: se conecta como un "dispositivo vinculado",
// igual que WhatsApp Web). Va contra los términos de WhatsApp y el número puede ser
// bloqueado: usar un número dedicado y que el cliente lo sepa.
//
// La sesión se guarda en `sessionDir`. Es una credencial: nunca a git.

import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import makeWASocket, { Browsers, DisconnectReason, useMultiFileAuthState, type GroupMetadata, type WASocket } from "baileys";
import { pino } from "pino";
import { errorMessage, log } from "./log.ts";
import { NotConnectedError } from "./outbox.ts";

type Options = {
  sessionDir: string;
  /** Se llama con cada QR nuevo mientras no está vinculado. */
  onQr?: (qr: string) => void;
  /** Vincular con código en vez de QR (número con código de país, sin +). */
  pairingPhone?: string;
};

import type { GroupInfo, WhatsAppState } from "./api-types.ts";

const statusCode = (err: unknown): number | undefined =>
  (err as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;

export async function isLinked(sessionDir: string): Promise<boolean> {
  try {
    const creds = JSON.parse(await readFile(join(sessionDir, "creds.json"), "utf8"));
    return Boolean(creds.me?.id);
  } catch {
    return false;
  }
}

export class WhatsApp {
  private readonly opts: Options;
  private sock: WASocket | undefined;
  private stopped = false;
  private retryMs = 2_000;
  private waiters: Array<() => void> = [];
  private groups = new Map<string, GroupMetadata>();
  state: WhatsAppState = "conectando";
  /** QR vigente mientras no está vinculado. */
  qr: string | undefined;
  /** Número vinculado (sin @). */
  phone: string | undefined;

  constructor(opts: Options) {
    this.opts = opts;
  }

  get connected(): boolean {
    return this.state === "conectado";
  }

  async start(): Promise<void> {
    if (this.stopped) return;
    const { state, saveCreds } = await useMultiFileAuthState(this.opts.sessionDir);
    const sock = makeWASocket({
      auth: state,
      logger: pino({ level: process.env.BAILEYS_LOG ?? "silent" }),
      browser: Browsers.appropriate("MigaCam"),
      markOnlineOnConnect: false, // que el celular siga recibiendo notificaciones
      syncFullHistory: false,
      cachedGroupMetadata: async (jid) => this.groups.get(jid),
    });
    this.sock = sock;
    sock.ev.on("creds.update", saveCreds);

    let pairingRequested = false;
    sock.ev.on("connection.update", (u) => {
      if (sock !== this.sock) return; // evento de un socket viejo
      if (u.qr) {
        this.state = "sin-vincular";
        this.qr = u.qr;
        if (this.opts.pairingPhone && !pairingRequested) {
          pairingRequested = true;
          sock.requestPairingCode(this.opts.pairingPhone).then(
            (code) => log.info(`Código de vinculación: ${code}`),
            (e) => log.error(`no se pudo pedir el código: ${errorMessage(e)}`),
          );
        } else if (!this.opts.pairingPhone) {
          this.opts.onQr?.(u.qr);
        }
      }
      if (u.connection === "open") {
        this.state = "conectado";
        this.qr = undefined;
        this.phone = sock.user?.id.split(/[:@]/)[0];
        this.retryMs = 2_000;
        log.info(`WhatsApp conectado (${this.phone ?? "?"})`);
        void this.refreshGroups().finally(() => this.waiters.splice(0).forEach((w) => w()));
      }
      if (u.connection === "close") {
        const wasLinked = this.state === "conectado";
        this.state = this.state === "sin-vincular" ? "sin-vincular" : "desconectado";
        if (this.stopped) return;
        const code = statusCode(u.lastDisconnect?.error);
        if (code === DisconnectReason.loggedOut) {
          log.error("WhatsApp cerró la sesión (desvinculado). Se genera un QR nuevo para volver a vincular.");
          this.phone = undefined;
          this.groups.clear();
          this.state = "sin-vincular";
          void rm(this.opts.sessionDir, { recursive: true, force: true })
            .then(() => this.start())
            .catch((e) => log.error(`error al reiniciar la sesión: ${errorMessage(e)}`));
          return;
        }
        if (code === DisconnectReason.connectionReplaced) {
          log.error("Otra instancia abrió la misma sesión de WhatsApp; esta deja de reconectar.");
          this.state = "desconectado";
          return;
        }
        const wait = code === DisconnectReason.restartRequired ? 0 : this.retryMs;
        this.retryMs = Math.min(this.retryMs * 2, 60_000);
        if (wasLinked || code !== DisconnectReason.timedOut) {
          log.warn(`WhatsApp desconectado (código ${code ?? "?"}); reconecto en ${wait / 1000} s`);
        }
        setTimeout(() => this.start().catch((e) => log.error(`error al reconectar: ${errorMessage(e)}`)), wait);
      }
    });
  }

  /** Espera a que conecte. Devuelve false si no conectó en `timeoutMs`. */
  waitOpen(timeoutMs: number): Promise<boolean> {
    if (this.connected) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(this.connected), timeoutMs);
      this.waiters.push(() => {
        clearTimeout(timer);
        resolve(this.connected);
      });
    });
  }

  async refreshGroups(): Promise<void> {
    if (!this.sock || !this.connected) return;
    try {
      this.groups = new Map(Object.entries(await this.sock.groupFetchAllParticipating()));
    } catch (e) {
      log.warn(`no se pudo leer la lista de grupos: ${errorMessage(e)}`);
    }
  }

  listGroups(): GroupInfo[] {
    return [...this.groups.values()]
      .map((g) => ({ id: g.id, subject: g.subject, size: g.participants.length }))
      .sort((a, b) => a.subject.localeCompare(b.subject));
  }

  async sendImage(photo: string, caption: string, to: string): Promise<void> {
    if (!this.connected || !this.sock) throw new NotConnectedError("WhatsApp desconectado");
    if (to.endsWith("@g.us") && !this.groups.has(to)) {
      throw new Error(`el número de MigaCam no está en el grupo ${to}`);
    }
    const image = await readFile(photo);
    try {
      await this.sock.sendMessage(to, { image, caption });
    } catch (e) {
      if (!this.connected) throw new NotConnectedError("WhatsApp se desconectó durante el envío");
      throw e;
    }
  }

  /** Desvincula el número. Después aparece un QR nuevo para vincular otro. */
  async unlink(): Promise<void> {
    if (this.sock && this.connected) {
      await this.sock.logout(); // dispara el cierre con loggedOut, que borra la sesión y reinicia
      return;
    }
    const old = this.sock;
    this.sock = undefined;
    await old?.end(undefined);
    await rm(this.opts.sessionDir, { recursive: true, force: true });
    this.state = "sin-vincular";
    await this.start();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.sock?.end(undefined);
  }
}
