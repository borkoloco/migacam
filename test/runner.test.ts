import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { capture, CaptureError, maskSecrets } from "../src/capture.ts";
import { digestAuthorization } from "../src/digest.ts";
import { collage, stamp } from "../src/imaging.ts";
import { nextTick } from "../src/runner.ts";

const at = (iso: string, tz = "America/Argentina/Buenos_Aires") => Temporal.PlainDateTime.from(iso).toZonedDateTime(tz);

test("el próximo disparo se alinea al reloj", () => {
  assert.equal(nextTick(at("2026-12-07T14:03:20"), 10).toPlainDateTime().toString(), "2026-12-07T14:10:00");
  assert.equal(nextTick(at("2026-12-07T14:10:00"), 10).toPlainDateTime().toString(), "2026-12-07T14:20:00");
  assert.equal(nextTick(at("2026-12-07T23:55:00"), 10).toPlainDateTime().toString(), "2026-12-08T00:00:00");
  assert.equal(nextTick(at("2026-12-07T14:59:59"), 15).toPlainDateTime().toString(), "2026-12-07T15:00:00");
});

test("cambio de hora en Chile: el horario sigue en hora local", () => {
  // En America/Santiago el 2026-09-06 a las 00:00 se adelanta a la 01:00.
  const tick = nextTick(at("2026-09-05T23:55:00", "America/Santiago"), 10);
  assert.equal(tick.toPlainDateTime().toString(), "2026-09-06T01:00:00");
});

test("no deja claves en los mensajes", () => {
  assert.equal(maskSecrets("rtsp://admin:clave@10.0.0.5/x"), "rtsp://***@10.0.0.5/x");
});

test("digest: ejemplo del RFC 2617", () => {
  const header = digestAuthorization({
    challenge: 'Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"',
    user: "Mufasa",
    password: "Circle Of Life",
    method: "GET",
    uri: "/dir/index.html",
    cnonce: "0a4f113b",
    nc: "00000001",
  });
  assert.match(header, /response="6629fae49393a05397450978507c4ef1"/);
  assert.match(header, /opaque="5ccc069c403ebaf9f0171e9517f40e41"/);
});

test("fuente de prueba: genera JPG o falla a pedido", async () => {
  const img = await capture({ type: "test", seed: 1, fail: false });
  assert.equal((await sharp(img).metadata()).format, "jpeg");
  await assert.rejects(capture({ type: "test", seed: 1, fail: true }), CaptureError);
});

test("el sello no cambia el tamaño de la foto", async () => {
  const img = await sharp({ create: { width: 1920, height: 1080, channels: 3, background: "#888" } }).jpeg().toBuffer();
  const meta = await sharp(await stamp(img, "Entrada horno · 14:30 · 11/12/2026")).metadata();
  assert.deepEqual([meta.width, meta.height], [1920, 1080]);
});

test("collage en grilla", async () => {
  const img = await sharp({ create: { width: 1280, height: 720, channels: 3, background: "#888" } }).jpeg().toBuffer();
  const size = async (n: number) => {
    const m = await sharp(await collage(Array(n).fill(img))).metadata();
    return [m.width, m.height];
  };
  assert.deepEqual(await size(1), [960, 540]);
  assert.deepEqual(await size(3), [2 * 960 + 6, 2 * 540 + 6]);
  assert.deepEqual(await size(5), [3 * 960 + 12, 2 * 540 + 6]);
});
