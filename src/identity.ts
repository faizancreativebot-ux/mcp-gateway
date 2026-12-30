import { createPublicKey, createPrivateKey, sign, verify, randomUUID, timingSafeEqual, createHash } from "node:crypto";
import type { KeyObject } from "node:crypto";

type Claims = { sub: string; aud: string; iat: number; exp: number; jti: string };
const header = Buffer.from(JSON.stringify({ alg: "EdDSA", typ: "JWT" })).toString("base64url");
const enc = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url");
const decode = (x: string): unknown => {
  if (!/^[A-Za-z0-9_-]+$/.test(x) || Buffer.from(x, "base64url").toString("base64url") !== x) throw new Error("invalid encoding");
  return JSON.parse(Buffer.from(x, "base64url").toString("utf8"));
};
export function loadKeys(input: Record<string, string>, allowEmpty = false): Map<string, KeyObject> {
  const keys = new Map<string, KeyObject>();
  for (const [principal, pem] of Object.entries(input)) {
    if (!principal || typeof pem !== "string" || !pem.includes("BEGIN PUBLIC KEY")) throw new Error("Expected Ed25519 public key PEM");
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== "ed25519") throw new Error("Expected Ed25519 public key");
    keys.set(principal, key);
  }
  if (!keys.size && !allowEmpty) throw new Error("At least one identity is required");
  return keys;
}
export function issueToken(privatePem: string, principal: string, audience: string, ttl = 300, now = Math.floor(Date.now()/1000)) {
  if (!principal || !audience || !Number.isInteger(ttl) || ttl < 1 || ttl > 300) throw new Error("Invalid token options");
  const key = createPrivateKey(privatePem);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("Expected Ed25519 private key");
  const payload = enc({ sub: principal, aud: audience, iat: now, exp: now + ttl, jti: randomUUID() } satisfies Claims);
  const message = header + "." + payload;
  return message + "." + sign(null, Buffer.from(message), key).toString("base64url");
}
export function authenticate(authorization: string | undefined | null, keys: ReadonlyMap<string, KeyObject>, audience: string, now = Math.floor(Date.now()/1000)): Claims | undefined {
  try {
    if (!authorization?.startsWith("Bearer ") || authorization.length > 8192) return;
    const parts = authorization.slice(7).split(".");
    if (parts.length !== 3) return;
    const [h, body, signature] = parts as [string, string, string];
    if (h !== header || !/^[A-Za-z0-9_-]+$/.test(signature)) return;
    const sig = Buffer.from(signature, "base64url");
    if (sig.length !== 64 || sig.toString("base64url") !== signature) return;
    const c = decode(body) as Partial<Claims> | null;
    if (!c || typeof c !== "object" || typeof c.sub !== "string" || c.aud !== audience ||
        typeof c.iat !== "number" || typeof c.exp !== "number" || !Number.isSafeInteger(c.iat) || !Number.isSafeInteger(c.exp) ||
        c.iat > now || c.exp <= now || c.exp <= c.iat || c.exp-c.iat > 300 || typeof c.jti !== "string" || !c.jti) return;
    const key = keys.get(c.sub);
    if (!key || !verify(null, Buffer.from(h + "." + body), key, sig)) return;
    return c as Claims;
  } catch { return; }
}
export function adminAuthorized(header: string | undefined, secret: string): boolean {
  if (!header?.startsWith("Bearer ") || header.length > 8192) return false;
  const hash = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(hash(header.slice(7)), hash(secret));
}
