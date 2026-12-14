import { useState } from "react";
import { api, formatPhone, usePolling, when } from "./api.ts";

const WA_LABEL = {
  conectado: "Conectado",
  "sin-vincular": "Sin vincular",
  conectando: "Conectando…",
  desconectado: "Desconectado",
  desactivado: "Desactivado",
} as const;

export function Estado() {
  const { data, error, reload } = usePolling(api.estado, 5_000);
  const [busy, setBusy] = useState<"probar" | "mandar">();
  const [actionError, setActionError] = useState<string>();

  async function sacar(enviar: boolean) {
    setBusy(enviar ? "mandar" : "probar");
    setActionError(undefined);
    try {
      await api.sacarFotos(enviar);
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  }

  if (!data) return <p className="muted">{error ? `No se pudo conectar: ${error}` : "Cargando…"}</p>;

  const wa = data.whatsapp;
  const last = data.ultimoCiclo;

  return (
    <section>
      <div className="stats">
        <div className="stat">
          <span className="stat-label">Próxima foto</span>
          <strong>{data.proximaFoto ? when(data.proximaFoto, data.ahora) : "Sin horario"}</strong>
          <span className="muted">{data.enHorario ? "En horario de producción" : "Fuera de horario"}</span>
        </div>
        <div className="stat">
          <span className="stat-label">WhatsApp</span>
          <strong className={wa.estado === "conectado" ? "ok" : "bad"}>{WA_LABEL[wa.estado]}</strong>
          <span className="muted">
            {wa.numero ? formatPhone(wa.numero) : wa.estado === "sin-vincular" ? <a href="#whatsapp">Vincular →</a> : " "}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Esperando envío</span>
          <strong className={data.enCola > 0 ? "warn" : ""}>{data.enCola}</strong>
          <span className="muted">{data.enCola > 0 ? "Salen cuando haya conexión" : "Nada pendiente"}</span>
        </div>
      </div>

      <div className="actions">
        <button onClick={() => sacar(false)} disabled={!!busy || data.sacandoFotos}>
          {busy === "probar" ? "Sacando…" : "Probar cámaras"}
        </button>
        <button className="primary" onClick={() => sacar(true)} disabled={!!busy || data.sacandoFotos}>
          {busy === "mandar" ? "Sacando y mandando…" : "Sacar y mandar ahora"}
        </button>
        <span className="muted small">"Probar cámaras" saca las fotos pero no las manda.</span>
      </div>
      {actionError && <p className="error">{actionError}</p>}

      <h2>
        Últimas fotos {last && <span className="muted">· {when(last.at, data.ahora)}</span>}
      </h2>
      {!last ? (
        <p className="muted">Todavía no se sacaron fotos desde que arrancó el programa. Probá las cámaras.</p>
      ) : (
        <div className="grid">
          {last.points.map((p) => (
            <figure key={p.id} className="card">
              <a href={`/fotos/${p.photo}`} target="_blank" rel="noreferrer">
                <img src={`/fotos/${p.photo}`} alt={p.label} loading="lazy" />
              </a>
              <figcaption>
                <strong>{p.label}</strong>
                {p.ok ? <span className="badge ok">OK</span> : <span className="badge bad">Sin imagen</span>}
                {p.error && <p className="error small">{p.error}</p>}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
