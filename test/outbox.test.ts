import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MAX_ATTEMPTS, NotConnectedError, Outbox } from "../src/outbox.ts";

function setup(n: number) {
  const dir = mkdtempSync(join(tmpdir(), "migacam-"));
  const photos = Array.from({ length: n }, (_, i) => {
    const p = join(dir, `${i}.jpg`);
    writeFileSync(p, "x");
    return p;
  });
  return { box: new Outbox(join(dir, "cola")), photos };
}

test("sin conexión: corta, no pierde nada y manda en orden cuando vuelve", async () => {
  const { box, photos } = setup(3);
  for (const p of photos) await box.add(p, p.slice(-5), "g@g.us");
  const sent: string[] = [];
  let online = true;
  const send = async (_p: string, caption: string) => {
    if (!online) throw new NotConnectedError("offline");
    sent.push(caption);
    if (sent.length === 1) online = false;
  };
  assert.equal(await box.flush(send), 1);
  assert.equal((await box.pending()).length, 2);
  online = true;
  assert.equal(await box.flush(send), 2);
  assert.deepEqual(sent, ["0.jpg", "1.jpg", "2.jpg"]);
});

test("sin conexión no cuenta como intento fallido", async () => {
  const { box, photos } = setup(1);
  await box.add(photos[0]!, "a", "g@g.us");
  for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
    await box.flush(async () => {
      throw new NotConnectedError("offline");
    });
  }
  assert.equal((await box.pending()).length, 1);
});

test("un envío que falla siempre termina en fallidas/ y no traba la cola", async () => {
  const { box, photos } = setup(2);
  await box.add(photos[0]!, "mala", "g@g.us");
  await box.add(photos[1]!, "buena", "g@g.us");
  const sent: string[] = [];
  const send = async (_p: string, caption: string) => {
    if (caption === "mala") throw new Error("rechazada");
    sent.push(caption);
  };
  for (let i = 0; i < MAX_ATTEMPTS; i++) await box.flush(send);
  assert.deepEqual(sent, ["buena"]);
  assert.equal((await box.pending()).length, 0);
  assert.equal(readdirSync(box.failedDir).length, 1);
});
