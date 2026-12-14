import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ConfigError, ConfigStore, isActive, loadConfig, type Schedule, validateRaw } from "../src/config.ts";

const TZ = "America/Argentina/Buenos_Aires";
const at = (iso: string) => Temporal.PlainDateTime.from(iso).toZonedDateTime(TZ);
const sched = (days: number[], start: string, end: string): Schedule => ({
  days: new Set(days),
  start: Temporal.PlainTime.from(start),
  end: Temporal.PlainTime.from(end),
});

test("horario dentro del mismo día", () => {
  const s = sched([1], "06:00", "22:00"); // lunes
  assert.ok(isActive(s, at("2026-12-07T06:00")));
  assert.ok(!isActive(s, at("2026-12-07T22:00")));
  assert.ok(!isActive(s, at("2026-12-08T12:00"))); // martes
});

test("turno que cruza la medianoche", () => {
  const s = sched([1], "22:00", "06:00"); // turno noche del lunes
  assert.ok(isActive(s, at("2026-12-07T23:00")));
  assert.ok(isActive(s, at("2026-12-08T03:00"))); // madrugada del martes = turno del lunes
  assert.ok(!isActive(s, at("2026-12-07T03:00"))); // madrugada del lunes = turno del domingo
});

test("domingo a la noche cruzando al lunes", () => {
  const s = sched([7], "22:00", "06:00");
  assert.ok(isActive(s, at("2026-12-07T02:00"))); // lunes 02:00 = turno del domingo
});

const POINT = { id: "a", source: { type: "test" } };

test("destinos de WhatsApp: números y grupos", () => {
  const raw = validateRaw({ points: [POINT], whatsapp: { destinos: ["+54 9 385 123-4567", "120363000000000001@g.us"] } });
  assert.deepEqual(raw.whatsapp.destinos, ["5493851234567", "120363000000000001@g.us"]);
  assert.throws(() => validateRaw({ points: [POINT], whatsapp: { destinos: ["Grupo Calidad"] } }), ConfigError);
});

function writeConfig(yaml: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "migacam-")), "config.yaml");
  writeFileSync(path, yaml);
  return path;
}

test("carga config con variables de .env y valores por defecto", () => {
  const path = writeConfig(`
timezone: ${TZ}
whatsapp: {destinos: ["5491100000000", "1203@g.us"]}
points:
  - id: horno
    source: {type: rtsp, url: "rtsp://\${CAM_USER}:\${CAM_PASS}@10.0.0.5/s"}
`);
  const cfg = loadConfig(path, { CAM_USER: "admin", CAM_PASS: "x" });
  assert.equal(cfg.intervalMinutes, 10);
  assert.equal(cfg.sendMode, "individual");
  assert.equal(cfg.points[0]?.label, "horno");
  assert.deepEqual(cfg.points[0]?.source, { type: "rtsp", url: "rtsp://admin:x@10.0.0.5/s", transport: "tcp" });
  assert.equal(cfg.schedule.days.size, 7);
  assert.deepEqual(cfg.whatsapp.destinations, ["5491100000000@s.whatsapp.net", "1203@g.us"]);
});

test("errores de configuración claros", () => {
  const missingVar = writeConfig(`points: [{id: a, source: {type: rtsp, url: "\${NO_EXISTE}"}}]`);
  assert.throws(() => loadConfig(missingVar, {}), /NO_EXISTE/);
  const badTime = writeConfig(`schedule: {start: "25:00"}\npoints: [{id: a, source: {type: test}}]`);
  assert.throws(() => loadConfig(badTime, {}), /HH:MM/);
  const dup = writeConfig(`points: [{id: a, source: {type: test}}, {id: a, source: {type: test}}]`);
  assert.throws(() => loadConfig(dup, {}), /repetido/);
  const badTz = writeConfig(`timezone: Marte/Olympus\npoints: [{id: a, source: {type: test}}]`);
  assert.throws(() => loadConfig(badTz, {}), /zona horaria/);
});

test("guardar desde el panel: valida, conserva comentarios y aplica en caliente", () => {
  const path = writeConfig(`# comentario de arriba\ninterval_minutes: 10\npoints: [{id: a, source: {type: test}}]\n`);
  const store = new ConfigStore(path, {});
  store.save({ ...store.raw, interval_minutes: 15 });
  assert.equal(store.current.intervalMinutes, 15);
  const text = readFileSync(path, "utf8");
  assert.match(text, /# comentario de arriba/);
  assert.match(text, /interval_minutes: 15/);

  // Un cambio inválido no toca ni el archivo ni la config en memoria.
  assert.throws(() => store.save({ ...store.raw, interval_minutes: 0 }), ConfigError);
  assert.equal(store.current.intervalMinutes, 15);
  assert.equal(readFileSync(path, "utf8"), text);
});
