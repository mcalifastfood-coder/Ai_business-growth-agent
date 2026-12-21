/**
 * Structured single-line JSON logs for Cloudflare Workers Logs / Observability.
 * Never pass secrets, tokens, cookies, passwords, or raw prospect data.
 */
export function logEvent(level, event, fields = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}

export function newRequestId() {
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : "req-" + Date.now().toString(36);
}
