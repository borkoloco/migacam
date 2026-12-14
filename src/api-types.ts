// Tipos que comparten el servidor y el panel web. Sin imports de Node.

export type { RawConfig } from "./schema.ts";

export type PointResult = {
  id: string;
  label: string;
  ok: boolean;
  error?: string;
  /** Foto con sello, relativa a la carpeta de fotos (se sirve en /fotos/…). */
  photo: string;
};

export type CycleResult = { at: string; points: PointResult[]; files: string[] };

export type WhatsAppState = "sin-vincular" | "conectando" | "conectado" | "desconectado" | "desactivado";

export type EstadoResponse = {
  ahora: string;
  zonaHoraria: string;
  enHorario: boolean;
  proximaFoto: string | null;
  sacandoFotos: boolean;
  enCola: number;
  whatsapp: { estado: WhatsAppState; numero: string | null };
  ultimoCiclo: CycleResult | null;
};

export type GroupInfo = { id: string; subject: string; size: number };

export type WhatsAppResponse = {
  estado: WhatsAppState;
  numero: string | null;
  /** QR como data URL (imagen), mientras no está vinculado. */
  qr: string | null;
  grupos: GroupInfo[];
};
