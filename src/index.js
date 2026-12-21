import { routeAgentRequest } from "agents";
import { GrowthOpsAgent } from "./growth-ops-agent.js";

export { GrowthOpsAgent };

const AGENT_BINDINGS = new Set(["GROWTH_AGENT"]);

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Find better leads, understand customer needs, and grow your business with AI-assisted workflows.">
  <title>AI Business Growth Agent</title>
  <style>
    :root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,sans-serif}*{box-sizing:border-box}body{margin:0;background:#0b1020;color:#f4f6ff}main{max-width:1040px;margin:auto;padding:80px 24px}nav{color:#aab4d0;font-size:14px;letter-spacing:.08em;text-transform:uppercase}.hero{padding:90px 0 64px}h1{font-size:clamp(42px,7vw,76px);line-height:1.02;letter-spacing:-.05em;max-width:800px;margin:18px 0}p{color:#aab4d0;font-size:18px;line-height:1.7;max-width:680px}.actions{display:flex;gap:14px;flex-wrap:wrap;margin-top:30px}.button{display:inline-block;padding:14px 20px;border-radius:10px;background:#7c6cff;color:white;text-decoration:none;font-weight:650}.muted{border:1px solid #303955;background:transparent}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:16px;margin:45px 0}.card{padding:22px;border:1px solid #26304b;border-radius:14px;background:#11182b}.card h2{font-size:18px}.card p{font-size:14px;margin-bottom:0}.fine{font-size:13px;color:#7885a7}footer{border-top:1px solid #26304b;padding-top:22px}
  </style>
</head>
<body><main>
  <nav>AI Business Growth Agent</nav>
  <section class="hero">
    <p class="fine">A smarter workflow for business growth</p>
    <h1>Find better leads. Grow your business.</h1>
    <p>Discover potential customers, understand what they need, and prepare relevant conversations with one focused growth workspace.</p>
    <div class="actions"><a class="button" href="#how-it-works">Explore the workflow</a><a class="button muted" href="https://github.com/mcalifastfood-coder/Ai_business-growth-agent">View project</a></div>
  </section>
  <section id="how-it-works" class="grid">
    <article class="card"><h2>01 · Discover</h2><p>Organize potential customers and the businesses they represent.</p></article>
    <article class="card"><h2>02 · Understand</h2><p>Summarize public business signals and likely customer needs.</p></article>
    <article class="card"><h2>03 · Engage</h2><p>Prepare relevant, human-reviewed outreach for your audience.</p></article>
    <article class="card"><h2>04 · Follow up</h2><p>Keep conversations and next steps organized in one workflow.</p></article>
  </section>
  <footer><p class="fine">Early-access product. AI, email delivery, customer accounts, and paid subscriptions are not yet enabled.</p></footer>
</main></body></html>`;

function onlyGrowthAgent(_request, route) {
  if (!AGENT_BINDINGS.has(route.className)) {
    return new Response("Not found", { status: 404 });
  }
}

export default {
  async fetch(request, env) {
    const agentResponse = await routeAgentRequest(request, env, {
      onBeforeRequest: onlyGrowthAgent,
      onBeforeConnect: onlyGrowthAgent
    });
    if (agentResponse) return agentResponse;

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
    }
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      const response = Response.json({
        ok: true,
        service: "AI Business Growth Agent",
        version: "0.2.0-agents-foundation",
        database: env.DB ? "configured" : "not_configured",
        kv: env.KV ? "configured" : "not_configured",
        durableAgent: env.GROWTH_AGENT ? "configured" : "not_configured",
        integrations: { ai: "not_configured", email: "not_configured", payments: "not_configured" }
      }, { headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
      return request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
    }
    if (url.pathname.startsWith("/api/")) {
      const response = Response.json({ error: "Not found" }, { status: 404, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
      return request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
    }
    return new Response(request.method === "HEAD" ? null : html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-frame-options": "DENY",
        "permissions-policy": "camera=(), microphone=(), geolocation=()",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; upgrade-insecure-requests"
      }
    });
  }
};
