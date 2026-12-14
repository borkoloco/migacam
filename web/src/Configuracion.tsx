import { useEffect, useMemo, useState } from "react";
import { api, formatPhone, type GroupInfo, type RawConfig } from "./api.ts";

type Point = RawConfig["points"][number];
type Source = Point["source"];
/** Punto en edición. `nuevo`: todavía no se guardó, así que su id se arma con el nombre. */
type EditPoint = Point & { nuevo?: boolean; key: string };
type Form = Omit<RawConfig, "points"> & { points: EditPoint[] };

const DAYS: { id: RawConfig["schedule"]["days"][number]; label: string }[] = [
  { id: "mon", label: "Lu" },
  { id: "tue", label: "Ma" },
  { id: "wed", label: "Mi" },
  { id: "thu", label: "Ju" },
  { id: "fri", label: "Vi" },
  { id: "sat", label: "Sá" },
  { id: "sun", label: "Do" },
];

const ZONES = [
  { id: "", label: "La del equipo" },
  { id: "America/Argentina/Buenos_Aires", label: "Argentina" },
  { id: "America/Santiago", label: "Chile" },
];

const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "punto";

let keySeq = 0;
const toForm = (raw: RawConfig): Form => ({ ...raw, points: raw.points.map((p) => ({ ...p, key: `p${keySeq++}` })) });

function toRaw(form: Form): RawConfig {
  const used = new Set(form.points.filter((p) => !p.nuevo).map((p) => p.id));
  const points = form.points.map(({ nuevo, key: _key, ...p }) => {
    if (!nuevo) return p;
    let id = slug(p.label ?? "");
    for (let n = 2; used.has(id); n++) id = `${slug(p.label ?? "")}-${n}`;
    used.add(id);
    return { ...p, id };
  });
  return { ...form, points };
}

export function Configuracion() {
  const [saved, setSaved] = useState<RawConfig>();
  const [form, setForm] = useState<Form>();
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [waConnected, setWaConnected] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string }>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.config().then((raw) => {
      setSaved(raw);
      setForm(toForm(raw));
    }, (e: Error) => setStatus({ kind: "error", text: e.message }));
    api.whatsapp().then((wa) => {
      setGroups(wa.grupos);
      setWaConnected(wa.estado === "conectado");
    }, () => {});
  }, []);

  const dirty = useMemo(() => form && saved && JSON.stringify(toRaw(form)) !== JSON.stringify(saved), [form, saved]);

  if (!form) return <p className="muted">{status?.text ?? "Cargando…"}</p>;

  const set = (patch: Partial<Form>) => {
    setForm({ ...form, ...patch });
    setStatus(undefined);
  };
  const setPoint = (key: string, patch: Partial<EditPoint>) =>
    set({ points: form.points.map((p) => (p.key === key ? ({ ...p, ...patch } as EditPoint) : p)) });

  async function save() {
    setSaving(true);
    try {
      const raw = await api.guardarConfig(toRaw(form!));
      setSaved(raw);
      setForm(toForm(raw));
      setStatus({ kind: "ok", text: "Guardado. Los cambios ya se aplicaron." });
    } catch (e) {
      setStatus({ kind: "error", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="narrow form">
      <fieldset>
        <legend>Cada cuánto sacar fotos</legend>
        <div className="row">
          <label className="inline">
            Cada
            <input
              type="number"
              min={1}
              max={1440}
              value={form.interval_minutes}
              onChange={(e) => set({ interval_minutes: Number(e.target.value) })}
              className="short"
            />
            minutos
          </label>
          <div className="chips">
            {[5, 10, 15, 30, 60].map((m) => (
              <button key={m} type="button" className={form.interval_minutes === m ? "chip on" : "chip"} onClick={() => set({ interval_minutes: m })}>
                {m}
              </button>
            ))}
          </div>
        </div>
        <p className="muted small">Se alinea al reloj: con 10 minutos, saca a las 14:00, 14:10, 14:20…</p>
      </fieldset>

      <fieldset>
        <legend>Horario de producción</legend>
        <div className="chips">
          {DAYS.map((d) => {
            const on = form.schedule.days.includes(d.id);
            return (
              <button
                key={d.id}
                type="button"
                className={on ? "chip on" : "chip"}
                onClick={() =>
                  set({
                    schedule: {
                      ...form.schedule,
                      days: on ? form.schedule.days.filter((x) => x !== d.id) : DAYS.map((x) => x.id).filter((x) => x === d.id || form.schedule.days.includes(x)),
                    },
                  })
                }
              >
                {d.label}
              </button>
            );
          })}
        </div>
        <div className="row">
          <label className="inline">
            Desde
            <input type="time" value={form.schedule.start} onChange={(e) => set({ schedule: { ...form.schedule, start: e.target.value } })} />
          </label>
          <label className="inline">
            hasta
            <input type="time" value={form.schedule.end} onChange={(e) => set({ schedule: { ...form.schedule, end: e.target.value } })} />
          </label>
          <label className="inline">
            Zona horaria
            <select value={ZONES.some((z) => z.id === form.timezone) ? form.timezone : "otra"} onChange={(e) => set({ timezone: e.target.value === "otra" ? form.timezone : e.target.value })}>
              {ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
              {!ZONES.some((z) => z.id === form.timezone) && <option value="otra">{form.timezone}</option>}
            </select>
          </label>
        </div>
        <p className="muted small">
          Fuera de este horario no se sacan fotos. Si "hasta" es antes que "desde", el turno cruza la medianoche. Si son
          iguales, todo el día.
        </p>
      </fieldset>

      <fieldset>
        <legend>Qué se manda</legend>
        {(
          [
            ["individual", "Una foto por punto", "Como hoy: un mensaje con la foto de cada punto."],
            ["collage", "Todas juntas", "Un solo mensaje con todos los puntos en una imagen."],
            ["none", "No mandar", "Solo guardar las fotos en el equipo."],
          ] as const
        ).map(([value, label, hint]) => (
          <label key={value} className="radio">
            <input type="radio" name="mode" checked={form.send.mode === value} onChange={() => set({ send: { mode: value } })} />
            <span>
              <strong>{label}</strong> <span className="muted small">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <Destinos destinos={form.whatsapp.destinos} groups={groups} waConnected={waConnected} onChange={(destinos) => set({ whatsapp: { destinos } })} />

      <fieldset>
        <legend>Puntos de la línea</legend>
        {form.points.map((p) => (
          <PointEditor
            key={p.key}
            point={p}
            canRemove={form.points.length > 1}
            onChange={(patch) => setPoint(p.key, patch)}
            onRemove={() => {
              if (confirm(`¿Sacar el punto "${p.label ?? p.id}"?`)) set({ points: form.points.filter((x) => x.key !== p.key) });
            }}
          />
        ))}
        <button
          type="button"
          onClick={() =>
            set({
              points: [
                ...form.points,
                { id: "", label: `Punto ${form.points.length + 1}`, source: { type: "rtsp", url: "", transport: "tcp" }, nuevo: true, key: `p${keySeq++}` },
              ],
            })
          }
        >
          + Agregar punto
        </button>
      </fieldset>

      <div className="savebar">
        {status && <pre className={status.kind === "ok" ? "ok-text" : "error"}>{status.text}</pre>}
        <div className="actions">
          <button type="button" disabled={!dirty || saving} onClick={() => saved && setForm(toForm(saved))}>
            Descartar
          </button>
          <button type="button" className="primary" disabled={!dirty || saving} onClick={save}>
            {saving ? "Guardando…" : "Guardar cambios"}
          </button>
        </div>
      </div>
    </section>
  );
}

function Destinos({
  destinos,
  groups,
  waConnected,
  onChange,
}: {
  destinos: string[];
  groups: GroupInfo[];
  waConnected: boolean;
  onChange: (d: string[]) => void;
}) {
  const [phone, setPhone] = useState("");
  const [group, setGroup] = useState("");
  const name = (d: string) => (d.endsWith("@g.us") ? (groups.find((g) => g.id === d)?.subject ?? "Grupo (sin nombre)") : formatPhone(d));
  const available = groups.filter((g) => !destinos.includes(g.id));
  const phoneDigits = phone.replace(/\D/g, "");

  return (
    <fieldset>
      <legend>A quién se mandan</legend>
      {destinos.length === 0 ? (
        <p className="warn-text">Todavía no hay destinos: las fotos se guardan pero no se mandan.</p>
      ) : (
        <ul className="list">
          {destinos.map((d) => (
            <li key={d} className="row spread">
              <span>
                {d.endsWith("@g.us") ? "👥 " : "📱 "}
                {name(d)}
              </span>
              <button type="button" className="link" onClick={() => onChange(destinos.filter((x) => x !== d))}>
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="row">
        <select value={group} onChange={(e) => setGroup(e.target.value)} disabled={!available.length}>
          <option value="">{waConnected ? (available.length ? "Elegir un grupo…" : "No hay más grupos") : "Vinculá WhatsApp para ver los grupos"}</option>
          {available.map((g) => (
            <option key={g.id} value={g.id}>
              {g.subject} ({g.size})
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!group}
          onClick={() => {
            onChange([...destinos, group]);
            setGroup("");
          }}
        >
          Agregar grupo
        </button>
      </div>
      <div className="row">
        <input type="tel" placeholder="+54 9 385 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button
          type="button"
          disabled={phoneDigits.length < 8 || destinos.includes(phoneDigits)}
          onClick={() => {
            onChange([...destinos, phoneDigits]);
            setPhone("");
          }}
        >
          Agregar teléfono
        </button>
      </div>
      <p className="muted small">Teléfono con código de país y de área, como se marca desde el exterior.</p>
    </fieldset>
  );
}

const SOURCE_TYPES: { id: Source["type"]; label: string }[] = [
  { id: "rtsp", label: "Cámara IP (RTSP)" },
  { id: "snapshot", label: "URL de foto (HTTP)" },
  { id: "test", label: "Imagen de prueba" },
];

function newSource(type: Source["type"]): Source {
  switch (type) {
    case "rtsp":
      return { type, url: "", transport: "tcp" };
    case "snapshot":
      return { type, url: "", auth: "digest" };
    case "file":
      return { type, path: "" };
    case "test":
      return { type, seed: Math.floor(Math.random() * 1000), fail: false };
  }
}

function PointEditor({
  point,
  canRemove,
  onChange,
  onRemove,
}: {
  point: EditPoint;
  canRemove: boolean;
  onChange: (patch: Partial<EditPoint>) => void;
  onRemove: () => void;
}) {
  const s = point.source;
  const setSource = (patch: Partial<Source>) => onChange({ source: { ...s, ...patch } as Source });
  return (
    <div className="point">
      <div className="row">
        <label className="grow">
          Nombre
          <input value={point.label ?? ""} onChange={(e) => onChange({ label: e.target.value })} placeholder="Entrada horno" />
        </label>
        <label>
          Cámara
          <select value={s.type} onChange={(e) => onChange({ source: newSource(e.target.value as Source["type"]) })}>
            {SOURCE_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
            {s.type === "file" && <option value="file">Archivo</option>}
          </select>
        </label>
        {canRemove && (
          <button type="button" className="link danger-text" onClick={onRemove}>
            Sacar
          </button>
        )}
      </div>

      {s.type === "rtsp" && (
        <label>
          URL RTSP
          <input value={s.url} onChange={(e) => setSource({ url: e.target.value })} placeholder="rtsp://usuario:clave@192.168.1.64:554/stream1" spellCheck={false} />
        </label>
      )}
      {s.type === "snapshot" && (
        <>
          <label>
            URL de la foto
            <input value={s.url} onChange={(e) => setSource({ url: e.target.value })} placeholder="http://192.168.1.64/ISAPI/Streaming/channels/101/picture" spellCheck={false} />
          </label>
          <div className="row">
            <label className="grow">
              Usuario
              <input value={s.user ?? ""} onChange={(e) => setSource({ user: e.target.value || undefined })} />
            </label>
            <label className="grow">
              Clave
              <input type="password" value={s.password ?? ""} onChange={(e) => setSource({ password: e.target.value || undefined })} />
            </label>
          </div>
        </>
      )}
      {s.type === "file" && (
        <label>
          Archivo
          <input value={s.path} onChange={(e) => setSource({ path: e.target.value })} />
        </label>
      )}
      {s.type === "test" && (
        <label className="radio">
          <input type="checkbox" checked={s.fail} onChange={(e) => setSource({ fail: e.target.checked })} />
          <span>Simular una cámara que no responde</span>
        </label>
      )}
      {(s.type === "rtsp" || s.type === "snapshot") && (
        <p className="muted small">
          La clave se puede escribir directo o como <code>{"${CAM_PASS}"}</code> para tomarla del archivo .env.
        </p>
      )}
    </div>
  );
}
