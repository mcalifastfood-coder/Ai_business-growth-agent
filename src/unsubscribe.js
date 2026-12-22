import { newId } from "./http.js";

/**
 * Generate a random unsubscribe token (plain value) and its SHA-256 hash.
 * The plain value is embedded in email links; only the hash is stored.
 */
export async function createUnsubscribeToken({ organizationId, email, cryptoImpl = crypto }) {
  const plain = newId("unsub");
  const hash = await sha256Hex(plain, cryptoImpl);
  return { token: plain, tokenHash: hash, organizationId, email: String(email).trim().toLowerCase() };
}

export async function hashUnsubscribeToken(token, cryptoImpl = crypto) {
  return sha256Hex(token, cryptoImpl);
}

async function sha256Hex(value, cryptoImpl) {
  const subtle = cryptoImpl?.subtle;
  if (!subtle) throw new Error("crypto_subtle_unavailable");
  const data = new TextEncoder().encode(String(value));
  const digest = await subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Build an unsubscribe URL for a given token.
 */
export function buildUnsubscribeUrl(baseUrl, token) {
  const url = new URL("/unsubscribe", baseUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

/**
 * Persist a hashed unsubscribe token so the link can be validated later.
 * Idempotent: duplicate hashes are ignored.
 */
export async function storeUnsubscribeToken(db, { organizationId, email, tokenHash, now = new Date() }) {
  const normalized = String(email).trim().toLowerCase();
  const nowIso = (now instanceof Date ? now : new Date(now)).toISOString();
  await db.prepare(
    "INSERT OR IGNORE INTO unsubscribe_tokens (token_hash, organization_id, email, created_at, used_at) VALUES (?, ?, ?, ?, NULL)"
  ).bind(tokenHash, organizationId, normalized, nowIso).run();
}

/**
 * Create an unsubscribe token, persist its hash, and return the plain token + URL.
 */
export async function issueUnsubscribeLink(db, { organizationId, email, baseUrl, cryptoImpl = crypto, now = new Date() }) {
  const { token, tokenHash } = await createUnsubscribeToken({ organizationId, email, cryptoImpl });
  await storeUnsubscribeToken(db, { organizationId, email, tokenHash, now });
  const url = buildUnsubscribeUrl(baseUrl, token);
  return { token, tokenHash, url };
}