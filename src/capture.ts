// Sacar una foto de una cámara. Devuelve siempre un JPG.
//
// Tipos de fuente (campo `source` en config.yaml):
//   rtsp      cámara IP con RTSP, vía ffmpeg           {type: rtsp, url}
//   snapshot  URL HTTP que devuelve un JPG             {type: snapshot, url, user, password, auth: digest|basic}
//   file      imagen del disco, para probar            {type: file, path}
//   test      imagen generada, sin cámara              {type: test, seed, fail}

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import type { Source } from "./config.ts";
import { digestAuthorization } from "./digest.ts";

export class CaptureError extends Error {}

/** Saca usuario:clave de las URLs para que no queden en logs ni en el grupo. */
export function maskSecrets(text: string): string {
  return text.replace(/\/\/[^/@\s]+@/g, "//***@");
}

export async function capture(source: Source, timeoutMs = 20_000): Promise<Buffer> {
  let data: Buffer;
  switch (source.type) {
    case "rtsp":
      data = await rtsp(source.url, source.transport, timeoutMs);
      break;
    case "snapshot":
      data = await snapshot(source, timeoutMs);
      break;
    case "file":
      data = await readFile(source.path).catch(() => {
        throw new CaptureError(`no se pudo leer ${source.path}`);
      });
      break;
    case "test":
      data = await testImage(source.seed, source.fail);
      break;
  }
  return asJpeg(data);
}

async function asJpeg(data: Buffer): Promise<Buffer> {
  try {
    const { format } = await sharp(data).metadata();
    // El JPG de la cámara se guarda tal cual, sin recomprimir: es lo que va a analizar la IA.
    return format === "jpeg" ? data : await sharp(data).jpeg({ quality: 92 }).toBuffer();
  } catch {
    throw new CaptureError("la imagen no se pudo leer");
  }
}

function rtsp(url: string, transport: string, timeoutMs: number): Promise<Buffer> {
  const args = ["-hide_banner", "-loglevel", "error", "-rtsp_transport", transport, "-i", url,
    "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "2", "-"];
  return new Promise((resolve, reject) => {
    execFile("ffmpeg", args, { encoding: "buffer", timeout: timeoutMs, maxBuffer: 64 << 20 }, (err, stdout, stderr) => {
      // No usar err.message: incluye la línea de comando, con la URL y la clave.
      if (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return reject(new CaptureError("ffmpeg no está instalado"));
        if (err.killed) return reject(new CaptureError(`la cámara no respondió en ${timeoutMs / 1000} s`));
        const last = stderr.toString().trim().split("\n").at(-1);
        return reject(new CaptureError(maskSecrets(last || "ffmpeg falló")));
      }
      if (!stdout.length) return reject(new CaptureError("ffmpeg no devolvió imagen"));
      resolve(stdout);
    });
  });
}

async function get(url: string, headers: Record<string, string>, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new CaptureError(`no se pudo conectar (${(e as Error).name})`);
  }
}

async function snapshot(src: Extract<Source, { type: "snapshot" }>, timeoutMs: number): Promise<Buffer> {
  const headers: Record<string, string> = {};
  const user = src.user;
  const password = src.password ?? "";
  if (user && src.auth === "basic") {
    headers.authorization = `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
  }
  let res = await get(src.url, headers, timeoutMs);
  if (res.status === 401 && user && src.auth === "digest") {
    await res.body?.cancel();
    const challenge = res.headers.get("www-authenticate") ?? "";
    if (!/^digest/i.test(challenge)) throw new CaptureError("la cámara no pide digest; probar con auth: basic");
    const u = new URL(src.url);
    headers.authorization = digestAuthorization({ challenge, user, password, method: "GET", uri: u.pathname + u.search });
    res = await get(src.url, headers, timeoutMs);
  }
  if (res.status !== 200) throw new CaptureError(`la cámara respondió HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function testImage(seed: number | string, fail: boolean): Promise<Buffer> {
  if (fail) throw new CaptureError("falla simulada (fuente de prueba)");
  const h = createHash("sha1").update(String(seed)).digest("hex");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#${h.slice(0, 6)}"/><stop offset="1" stop-color="#${h.slice(6, 12)}"/>
    </linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <text x="640" y="382" text-anchor="middle" font-family="DejaVu Sans, Helvetica, Arial, sans-serif"
      font-size="64" font-weight="bold" fill="white" stroke="black" stroke-width="3" paint-order="stroke">IMAGEN DE PRUEBA</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}
