// Sello con punto y hora, imagen de "sin imagen" y collage.

import sharp from "sharp";

export const TILE = { width: 960, height: 540 };
const FONT = "DejaVu Sans, Helvetica, Arial, sans-serif";
const BG = "#141414";

const XML: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => XML[c] ?? c);
const pad = (n: number) => String(n).padStart(2, "0");

export const hhmm = (t: Temporal.ZonedDateTime) => `${pad(t.hour)}:${pad(t.minute)}`;

/** "Entrada horno · 14:30 · 11/12/2026" */
export function stampText(label: string, when: Temporal.ZonedDateTime): string {
  return `${label} · ${hhmm(when)} · ${pad(when.day)}/${pad(when.month)}/${when.year}`;
}

export async function stamp(img: Buffer, text: string): Promise<Buffer> {
  const { data, info } = await sharp(img).rotate().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const bar = Math.max(28, Math.round(h / 16));
  const size = Math.round(bar * 0.6);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${bar}">
    <rect width="100%" height="100%" fill="black" fill-opacity="0.67"/>
    <text x="${Math.round(bar / 3)}" y="${Math.round(bar / 2 + size * 0.36)}" font-family="${FONT}" font-size="${size}" fill="white">${esc(text)}</text>
  </svg>`;
  return sharp(data).composite([{ input: Buffer.from(svg), left: 0, top: h - bar }]).jpeg({ quality: 85 }).toBuffer();
}

export function noSignal(error: string): Promise<Buffer> {
  const { width: w, height: h } = TILE;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="100%" height="100%" fill="#5a1414"/>
    <text x="${w / 2}" y="${h / 2 - 10}" text-anchor="middle" font-family="${FONT}" font-size="${h / 8}" fill="white">SIN IMAGEN</text>
    <text x="${w / 2}" y="${h / 2 + 50}" text-anchor="middle" font-family="${FONT}" font-size="${h / 24}" fill="#ffc8c8">${esc(error.slice(0, 90))}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

export async function collage(images: Buffer[]): Promise<Buffer> {
  const n = images.length;
  const cols = n === 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const gap = 6;
  const { width: tw, height: th } = TILE;
  const tiles = await Promise.all(
    images.map((b) => sharp(b).rotate().resize(tw, th, { fit: "contain", background: BG }).toBuffer()),
  );
  return sharp({
    create: { width: cols * tw + (cols - 1) * gap, height: rows * th + (rows - 1) * gap, channels: 3, background: BG },
  })
    .composite(tiles.map((input, i) => ({ input, left: (i % cols) * (tw + gap), top: Math.floor(i / cols) * (th + gap) })))
    .jpeg({ quality: 85 })
    .toBuffer();
}
