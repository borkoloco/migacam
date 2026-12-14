import { useState } from "react";
import { api, formatPhone, usePolling } from "./api.ts";

export function WhatsApp() {
  const { data, error, reload } = usePolling(api.whatsapp, 3_000);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      await reload();
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <p className="muted">{error ? `No se pudo conectar: ${error}` : "Cargando…"}</p>;

  return (
    <section className="narrow">
      <p className="notice">
        MigaCam manda las fotos desde un <strong>número de WhatsApp propio</strong> (un chip dedicado), conectado como
        "dispositivo vinculado". No es la vía oficial de WhatsApp: el número puede ser bloqueado. No uses un número
        personal.
      </p>

      {data.estado === "conectado" ? (
        <>
          <h2>
            Conectado <span className="badge ok">{data.numero ? formatPhone(data.numero) : "OK"}</span>
          </h2>

          <h3>Grupos de este número</h3>
          {data.grupos.length === 0 ? (
            <p className="muted">Este número no está en ningún grupo. Agregalo al grupo desde otro celular.</p>
          ) : (
            <ul className="list">
              {data.grupos.map((g) => (
                <li key={g.id}>
                  <strong>{g.subject}</strong> <span className="muted">· {g.size} personas</span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">
            Para elegir a qué grupos se mandan las fotos, andá a <a href="#configuracion">Configuración</a>.
          </p>

          <div className="actions">
            <button onClick={() => run(api.actualizarGrupos)} disabled={busy}>
              Actualizar grupos
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={() => {
                if (confirm("¿Desvincular este número? Las fotos no se van a mandar hasta vincular otro.")) {
                  void run(api.desvincular);
                }
              }}
            >
              Desvincular
            </button>
          </div>
        </>
      ) : data.qr ? (
        <>
          <h2>Vincular el número de MigaCam</h2>
          <div className="qr-box">
            <img src={data.qr} alt="Código QR para vincular WhatsApp" width={300} height={300} />
            <ol>
              <li>Abrí WhatsApp en el celular del número de MigaCam.</li>
              <li>
                Andá a <strong>Menú → Dispositivos vinculados → Vincular dispositivo</strong>.
              </li>
              <li>Escaneá este código. Se renueva solo cada unos segundos.</li>
            </ol>
          </div>
        </>
      ) : (
        <h2 className="muted">{data.estado === "desactivado" ? "WhatsApp desactivado" : "Conectando con WhatsApp…"}</h2>
      )}
    </section>
  );
}
