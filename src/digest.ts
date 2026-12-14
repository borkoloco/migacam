// Autenticación HTTP Digest (RFC 7616), la que usan muchas cámaras para la URL de snapshot.

import { createHash, randomBytes } from "node:crypto";

export function parseChallenge(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of header.replace(/^Digest\s+/i, "").matchAll(/(\w+)=(?:"([^"]*)"|([^\s,]*))/g)) {
    if (m[1]) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? "";
  }
  return out;
}

const HASHES: Record<string, string> = { MD5: "md5", "SHA-256": "sha256" };

export function digestAuthorization(o: {
  challenge: string;
  user: string;
  password: string;
  method: string;
  uri: string;
  cnonce?: string;
  nc?: string;
}): string {
  const c = parseChallenge(o.challenge);
  const realm = c.realm ?? "";
  const nonce = c.nonce ?? "";
  const algorithm = (c.algorithm ?? "MD5").toUpperCase();
  const sess = algorithm.endsWith("-SESS");
  const hashName = HASHES[algorithm.replace(/-SESS$/, "")];
  if (!hashName) throw new Error(`algoritmo digest no soportado: ${algorithm}`);
  const H = (s: string) => createHash(hashName).update(s).digest("hex");

  const qop = c.qop?.split(",").map((s) => s.trim()).includes("auth") ? "auth" : undefined;
  const nc = o.nc ?? "00000001";
  const cnonce = o.cnonce ?? randomBytes(8).toString("hex");

  let ha1 = H(`${o.user}:${realm}:${o.password}`);
  if (sess) ha1 = H(`${ha1}:${nonce}:${cnonce}`);
  const ha2 = H(`${o.method}:${o.uri}`);
  const response = qop ? H(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : H(`${ha1}:${nonce}:${ha2}`);

  const parts = [`username="${o.user}"`, `realm="${realm}"`, `nonce="${nonce}"`, `uri="${o.uri}"`, `response="${response}"`];
  if (c.algorithm) parts.push(`algorithm=${c.algorithm}`);
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  if (c.opaque !== undefined) parts.push(`opaque="${c.opaque}"`);
  return `Digest ${parts.join(", ")}`;
}
