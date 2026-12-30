import { timingSafeEqual } from "node:crypto";
import type { TLSSocket } from "node:tls";

export function normalizeFingerprint(value: string): string {
  const normalized = value.replaceAll(":", "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalized)) throw new Error("Expected a SHA256 certificate fingerprint");
  return normalized;
}
export function equalSecret(a: string, b: string): boolean {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function authenticatedPeer(socket: TLSSocket, expected: string): boolean {
  if (!socket.authorized) return false;
  try {
    const fingerprint = socket.getPeerCertificate().fingerprint256;
    return typeof fingerprint === "string" && equalSecret(normalizeFingerprint(fingerprint), expected);
  } catch { return false; }
}
