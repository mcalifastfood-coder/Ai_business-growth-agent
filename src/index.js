import { routeAgentRequest } from "agents";
import { GrowthOpsAgent } from "./growth-ops-agent.js";
import { handleApi } from "./api.js";
import { handlePage } from "./ui/pages.js";
import { SITE_CSS } from "./ui/styles.js";
import { APP_JS } from "./ui/app-client.js";
import { ADMIN_JS } from "./ui/admin-client.js";
import { ApiError, SECURITY_HEADERS, errorJson, htmlResponse } from "./http.js";
import { emailDeliveryStatus } from "./email-provider.js";
import { readPlatformFlags } from "./store.js";

export { GrowthOpsAgent };

const ASSETS = Object.freeze({
  "/assets/site.css": { body: SITE_CSS, type: "text/css; charset=utf-8" },
  "/assets/app.js": { body: APP_JS, type: "text/javascript; charset=utf-8" },
  "/assets/admin.js": { body: ADMIN_JS, type: "text/javascript; charset=utf-8" }
});

const NOT_FOUND_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found — AI Business Growth Agent</title><link rel="stylesheet" href="/assets/site.css"></head><body><main class="auth-wrap"><div class="card auth-card"><h1 style="font-size:26px">Page not found</h1><p class="muted">The page you requested does not exist.</p><a class="btn" href="/">Back to home</a></div></main></body></html>`;

function assetResponse(request, asset) {
  return new Response(request.method === "HEAD" ? null : asset.body, {
    status: 200,
    headers: {
      "content-type": asset.type,
      "cache-control": "public, max-age=300",
      ...SECURITY_HEADERS
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    try {
      // Static assets (strict CSP pages load only same-origin scripts and styles).
      if (Object.hasOwn(ASSETS, url.pathname)) {
        if (method !== "GET" && method !== "HEAD") {
          return new Response(null, { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
        }
        return assetResponse(request, ASSETS[url.pathname]);
      }

      // Durable operations agent: metadata-only, disabled for WebSocket and pausable platform-wide.
      if (url.pathname.startsWith("/agents/")) {
        const flags = await readPlatformFlags(env);
        if (!flags.available || flags.jobsPaused) {
          const response = errorJson(503, "jobs_paused", "Background jobs are paused by the platform administrator.");
          return method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
        }
        return routeAgentRequest(request, env, {
          onBeforeConnect: async () => new Response("WebSocket connections are not enabled yet", {
            status: 403,
            headers: { "cache-control": "no-store", ...SECURITY_HEADERS }
          })
        }) ?? errorJson(404, "not_found", "Not found");
      }

      // Health endpoint: minimal, no customer data, no secret values.
      if (url.pathname === "/api/health") {
        if (method !== "GET" && method !== "HEAD") {
          return errorJson(405, "method_not_allowed", "Method not allowed", { allow: "GET, HEAD" });
        }
        const response = Response.json({
          ok: true,
          service: "AI Business Growth Agent",
          version: "0.3.0",
          database: env.DB ? "configured" : "not_configured",
          kv: env.KV ? "configured" : "not_configured",
          durableAgent: env.GROWTH_AGENT ? "configured" : "not_configured",
          auth: typeof env.SESSION_SIGNING_KEY === "string" && env.SESSION_SIGNING_KEY.length >= 32 ? "configured" : "not_configured",
          integrations: { ai: "not_configured", email: emailDeliveryStatus(env).configured ? "configured" : "not_configured", payments: "not_configured" },
          features: {
            accounts: "available",
            workspaces: "available",
            outreachSending: "disabled",
            billing: "setup_required",
            aiMode: "deterministic_rules"
          }
        }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
        return method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
      }

      // Authenticated JSON API.
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        return await handleApi(request, env, url);
      }

      // Public pages, auth pages, app shell, admin panel.
      const page = handlePage(request, env, url);
      if (page) return page;

      if (method !== "GET" && method !== "HEAD") {
        return errorJson(404, "not_found", "Not found");
      }
      return htmlResponse(request, NOT_FOUND_HTML, 404);
    } catch (error) {
      if (error instanceof ApiError) {
        return errorJson(error.status, error.code, error.message);
      }
      console.error("worker_error", error?.name ?? "Error");
      return errorJson(500, "internal_error", "Something went wrong. Try again.");
    }
  }
};
