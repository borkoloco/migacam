import { useCallback, useEffect, useState } from "react";
import type { CycleResult, EstadoResponse, GroupInfo, RawConfig, WhatsAppResponse } from "../../src/api-types.ts";

export type { CycleResult, EstadoResponse, GroupInfo, RawConfig, WhatsAppResponse };

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Error ${res.status}`);
  return body as T;
}

export const api = {
  estado: () => req<EstadoResponse>("/api/estado"),
  config: () => req<RawConfig>("/api/config"),
  guardarConfig: (raw: RawConfig) => req<RawConfig>("/api/config", { method: "PUT", body: JSON.stringify(raw) }),
  sacarFotos: (enviar: boolean) => req<CycleResult>(`/api/sacar-fotos?enviar=${enviar ? 1 : 0}`, { method: "POST" }),
  whatsapp: () => req<WhatsAppResponse>("/api/whatsapp"),
  actualizarGrupos: () => req<GroupInfo[]>("/api/whatsapp/grupos", { method: "POST" }),
  desvincular: () => req<{ ok: boolean }>("/api/whatsapp/desvincular", { method: "POST" }),
};

/** Las fechas vienen en hora de la planta: "2026-12-14T14:30:00-03:00[America/…]". */
export function parts(zoned: string) {
  const m = zoned.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return m ? { date: `${m[3]}/${m[2]}`, iso: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` } : undefined;
}

/** "hoy 14:30", "mañana 06:00" o "16/12 06:00". */
export function when(zoned: string, now: string): string {
  const a = parts(zoned);
  const b = parts(now);
  if (!a || !b) return zoned;
  if (a.iso === b.iso) return `hoy ${a.time}`;
  const tomorrow = new Date(`${b.iso}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (a.iso === tomorrow.toISOString().slice(0, 10)) return `mañana ${a.time}`;
  return `${a.date} ${a.time}`;
}

/** "5493851234567" → "+54 9 385 123 4567" (aproximado, solo para mostrar). */
export function formatPhone(d: string): string {
  const m = d.match(/^54(9)(\d{3})(\d{3})(\d{4})$/);
  return m ? `+54 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : `+${d}`;
}

/** Hook chico para pedir datos cada tantos segundos. */
export function usePolling<T>(fetcher: () => Promise<T>, everyMs: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const reload = useCallback(async () => {
    try {
      setData(await fetcher());
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [fetcher]);
  useEffect(() => {
    void reload();
    const id = setInterval(reload, everyMs);
    return () => clearInterval(id);
  }, [reload, everyMs]);
  return { data, error, reload };
}
