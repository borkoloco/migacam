// Esquema de config.yaml. Lo usan el programa y el panel web (solo zod, nada de Node).

import { z } from "zod";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "hora inválida, usar HH:MM");

export const SourceSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rtsp"), url: z.string().min(1, "falta la URL"), transport: z.enum(["tcp", "udp"]).default("tcp") }),
  z.object({
    type: z.literal("snapshot"),
    url: z.string().min(1, "falta la URL"),
    user: z.string().optional(),
    password: z.string().optional(),
    auth: z.enum(["digest", "basic"]).default("digest"),
  }),
  z.object({ type: z.literal("file"), path: z.string().min(1) }),
  z.object({ type: z.literal("test"), seed: z.union([z.number(), z.string()]).default(0), fail: z.boolean().default(false) }),
]);
export type Source = z.infer<typeof SourceSchema>;

/** Número con código de país (5493851234567) o ID de grupo (…@g.us). */
export const DestinationSchema = z
  .string()
  .trim()
  // A los números se les sacan espacios, +, guiones y paréntesis: "+54 9 385 123-4567" → "5493851234567".
  .transform((d) => (d.endsWith("@g.us") ? d : d.replace(/[\s+()-]/g, "")))
  .refine((d) => /^\d{8,15}$/.test(d) || /^[\d-]+@g\.us$/.test(d), "destino inválido: usar un número con código de país o un grupo");

export const ConfigSchema = z.object({
  interval_minutes: z.number().int().min(1, "mínimo 1 minuto").max(1440).default(10),
  timezone: z.string().default(""),
  schedule: z
    .object({
      days: z.array(z.enum(DAYS)).default([...DAYS]),
      start: Hhmm.default("00:00"),
      end: Hhmm.default("00:00"),
    })
    .prefault({}),
  send: z.object({ mode: z.enum(["individual", "collage", "none"]).default("individual") }).prefault({}),
  whatsapp: z.object({ destinos: z.array(DestinationSchema).default([]) }).prefault({}),
  storage_dir: z.string().default("fotos"),
  points: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9-]+$/, "el id usa minúsculas, números y guiones"),
        label: z.string().optional(),
        source: SourceSchema,
      }),
    )
    .min(1, "tiene que haber al menos un punto"),
});

/** config.yaml tal como está escrito (sin reemplazar las ${VAR}). */
export type RawConfig = z.infer<typeof ConfigSchema>;
export type RawConfigInput = z.input<typeof ConfigSchema>;
