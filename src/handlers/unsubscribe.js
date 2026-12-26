import { ApiError, json, newId, readJson } from "../http.js";
import { hashUnsubscribeToken } from "../unsubscribe.js";
import { addSuppression, findSuppressionEmail } from "../store.js";

export async function handleUnsubscribe(request, env, url) {
  const db = env?.DB;
  if (!db) throw new ApiError(503, "database_not_configured", "Database is not configured.");

  let token = url.searchParams.get("token");
  if (!token && request.method === "POST") {
    try {
      const body = await readJson(request);
      token = body?.token;
    } catch {
      token = null;
    }
  }
  if (typeof token !== "string" || !token.trim()) {
    throw new ApiError(400, "missing_token", "Unsubscribe token is required.");
  }

  const tokenHash = await hashUnsubscribeToken(token.trim());
  const row = await db.prepare("SELECT organization_id, email, used_at FROM unsubscribe_tokens WHERE token_hash = ?").bind(tokenHash).first();
  if (!row) throw new ApiError(404, "invalid_token", "Unsubscribe token is invalid or expired.");

  if (!row.used_at) {
    await db.prepare("UPDATE unsubscribe_tokens SET used_at = ? WHERE token_hash = ?").bind(new Date().toISOString(), tokenHash).run();
    try {
      await addSuppression(db, { organizationId: row.organization_id, email: row.email, reason: "unsubscribe", source: "unsubscribe_link", now: new Date().toISOString() });
    } catch {
      // Already suppressed or invalid; ignore.
    }
  }

  const already = await findSuppressionEmail(db, row.organization_id, row.email);
  if (request.method === "GET" || request.headers.get("accept")?.includes("text/html")) {
    const html = `<!doctype html><html><head><script async src="https://www.googletagmanager.com/gtag/js?id=G-D1QTQDKLYZ"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-D1QTQDKLYZ',{send_page_view:true,transport_type:'beacon'});</script></head><body><h1>Unsubscribed</h1><p>${row.email} has been removed from future messages.</p></body></html>`;
    return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  return json({ ok: true, email: row.email, suppressed: already });
}