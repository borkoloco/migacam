import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ConfigStore } from "../src/config.ts";
import type { RawConfig } from "../src/schema.ts";
import type { CycleResult } from "../src/runner.ts";
import type { EstadoResponse } from "../src/server.ts";
import { Runner } from "../src/runner.ts";
import { createApp } from "../src/server.ts";

function setup(password?: string) {
  const dir = mkdtempSync(join(tmpdir(), "migacam-"));
  const path = join(dir, "config.yaml");
  writeFileSync(path, `storage_dir: ${join(dir, "fotos")}\npoints: [{id: horno, label: Horno, source: {type: test, seed: 1}}]\n`);
  const store = new ConfigStore(path, {});
  const runner = new Runner(() => store.current);
  let rescheduled = 0;
  runner.reschedule = () => void rescheduled++;
  const app = createApp({ store, runner, wa: undefined, password, webDir: join(dir, "sin-web") });
  return { app, store, rescheduled: () => rescheduled };
}

const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;

const auth = (pass: string) => ({ authorization: `Basic ${Buffer.from(`admin:${pass}`).toString("base64")}` });

test("con clave: sin credenciales responde 401", async () => {
  const { app } = setup("secreta");
  assert.equal((await app.request("/api/estado")).status, 401);
  assert.equal((await app.request("/api/estado", { headers: auth("otra") })).status, 401);
  assert.equal((await app.request("/api/estado", { headers: auth("secreta") })).status, 200);
});

test("leer y guardar la configuración", async () => {
  const { app, store, rescheduled } = setup();
  const raw = await json<RawConfig>(app.request("/api/config"));
  assert.equal(raw.interval_minutes, 10);

  const ok = await app.request("/api/config", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...raw, interval_minutes: 15, whatsapp: { destinos: ["+54 9 11 1234-5678"] } }),
  });
  assert.equal(ok.status, 200);
  assert.equal(store.current.intervalMinutes, 15);
  assert.deepEqual(store.current.whatsapp.destinations, ["5491112345678@s.whatsapp.net"]);
  assert.equal(rescheduled(), 1);

  const bad = await app.request("/api/config", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...raw, points: [] }),
  });
  assert.equal(bad.status, 400);
  assert.match((await json<{ error: string }>(bad)).error, /al menos un punto/);
  assert.equal(store.current.intervalMinutes, 15);
});

test("sacar fotos ahora y verlas", async () => {
  const { app } = setup();
  const res = await app.request("/api/sacar-fotos?enviar=0", { method: "POST" });
  assert.equal(res.status, 200);
  const result = await json<CycleResult>(res);
  assert.equal(result.points[0]?.ok, true);

  const estado = await json<EstadoResponse>(app.request("/api/estado"));
  assert.equal(estado.ultimoCiclo?.points[0]?.label, "Horno");

  const photo = await app.request(`/fotos/${result.points[0]?.photo}`);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("content-type"), "image/jpeg");
});

test("no se puede salir de la carpeta de fotos", async () => {
  const { app } = setup();
  const res = await app.request("/fotos/../config.yaml");
  assert.notEqual(res.status, 200);
});
