import { htmlResponse, withSetCookies, redirect } from "../http.js";
import { csrfCookieIfMissing } from "../session-guard.js";
import { PLAN_CATALOG, FOUNDING_OFFER, billingStatus, publicPlanCatalog } from "../plan-catalog.js";
import { SCREENSHOTS } from "./screenshots.js";
import { LOGO_SVG } from "./logo.js";

const SUPPORT_URL = "mailto:support@scaleflow2027.online?subject=ScaleFlow%20Support%20Request";
const GA_ID = "G-D1QTQDKLYZ";
const GTM_HEAD = `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>\n<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID}',{send_page_view:true,transport_type:'beacon'});</script>`;
const GTM_NOSCRIPT = ``;

function publicHeader() {
  return `<div class="announcement-bar" id="seat-bar">Founding 100: loading seats... at $149 one-time (regular $999/mo).</div>
<header class="site-header"><div class="container nav-wrap">
  <a class="brand" href="/">${LOGO_SVG}<span class="brand-name">ScaleFlow</span></a>
  <nav class="nav" aria-label="Main navigation">
    <a href="/#features">Features</a>
    <a href="/#workflow">Workflow</a>
    <a href="/pricing">Pricing</a>
    <a href="/faq">FAQ</a>
    <a href="/contact">Contact</a>
  </nav>
  <div class="nav-actions">
    <a class="btn btn-ghost" href="/login">Sign in</a>
    <a class="btn" href="/signup">Start free</a>
  </div>
</div></header>`;
}

function publicFooter() {
  return `<footer class="site-footer"><div class="container">
  <div class="footer-links">
    <a href="/#features">Features</a>
    <a href="/pricing">Pricing</a>
    <a href="/faq">FAQ</a>
    <a href="/privacy">Privacy policy</a>
    <a href="/terms">Terms of service</a>
    <a href="/contact">Contact &amp; support</a>
    <a href="/login">Sign in</a>
  </div>
  <p>AI Business Growth Agent helps teams find better leads, understand their needs, and turn qualified conversations into growth. It does not promise or guarantee leads, sales, or revenue. AI agents run on Cloudflare Workers AI when the deployment binding is enabled. Email delivery for account emails depends on operator configuration. The Founding 100 annual offer is USD 149 one-time for 365 days, limited to the first 100 verified companies, with checkout through Polar and automatic activation after payment confirmation. Outreach sending runs only for verified, permitted addresses within the global 100 emails/day ceiling.</p>
  <p>&copy; 2026 AI Business Growth Agent. All rights reserved.</p>
</div></footer>`;
}

function publicPage({ title, description, body }) {
  return `<!doctype html>
<html lang="en">
<head>
${GTM_HEAD}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${description}">
<title>${title} — AI Business Growth Agent</title>
<link rel="stylesheet" href="/assets/site.css?v=ga10">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script src="/assets/app.js?v=ga10" defer></script>
<script src="/assets/chat.js?v=ga10" defer></script>
</head>
<body>${GTM_NOSCRIPT}
<a class="skip-link" href="#main">Skip to content</a>
${publicHeader()}
<main id="main">${body}</main>
${publicFooter()}
</body>
</html>`;
}

function planCards() {
  return publicPlanCatalog().map((plan) => `<article class="card price-card">
    <div class="row-between"><h3>${plan.name}</h3><span class="badge">Monthly reference price</span></div>
    <div class="price">$${plan.priceMonthlyUsd}<small>/month</small></div>
    <p class="muted small">Reference limits only. Self-serve monthly billing is not enabled.</p>
    <ul class="plan-list">
      <li>${plan.quotas.prospects.toLocaleString("en-US")} prospects / month</li>
      <li>${plan.quotas.campaignDrafts.toLocaleString("en-US")} outreach drafts / month</li>
      <li>${plan.quotas.reports.toLocaleString("en-US")} reports / month</li>
      <li>${plan.quotas.aiRuns.toLocaleString("en-US")} AI agent runs / month</li>
      <li>Workspace roles, invitations, and audit history</li>
    </ul>
    <a class="btn btn-secondary" href="/signup">Create a free account</a>
  </article>`).join("");
}

function foundingOfferCard(env, request) {
  const cookie = request && typeof request.headers.get("cookie") === "string" ? request.headers.get("cookie") : "";
  const hasSession = cookie.includes("__Host-sid=");
  const buyHref = hasSession ? "/app#/billing" : "/login?next=%2Fapp%23%2Fbilling";
  const billing = billingStatus(env);
  const checkoutLine = "Pay USD 149.00 through Polar Checkout. Your seat and 365-day access activate automatically after Polar confirms the payment.";
  return `<article class="card" id="founding" style="margin-top:24px;border-color:#3f7bff">
    <div class="row-between"><h3>Founding 100 Access</h3><span class="badge">First 100 verified companies</span></div>
    <div class="price">$${FOUNDING_OFFER.priceUsd}<small> one-time / 365 days</small></div>
    <p class="muted small" style="margin-top:8px">Regular monthly price after the first 100 companies: $999 / month. Founding 100 saves over 97%.</p>
    <ul class="plan-list">
      <li>USD ${FOUNDING_OFFER.priceUsd} paid once through Polar Checkout; no auto-renew.</li>
      <li>365 days of access from the verified payment time.</li>
      <li>Grants Agency-level limits (${PLAN_CATALOG.agency.quotas.prospects.toLocaleString("en-US")} prospects, ${PLAN_CATALOG.agency.quotas.campaignDrafts.toLocaleString("en-US")} drafts, ${PLAN_CATALOG.agency.quotas.reports} reports, ${PLAN_CATALOG.agency.quotas.aiRuns.toLocaleString("en-US")} AI runs per month).</li>
      <li>Limited to the first 100 companies with merchant-verified payments.</li>
      <li>Automatic activation: after Polar confirms the payment, your seat and 365-day access appear in Billing.</li>
      <li>Founding seats claimed: <span id="claimed-seats">—</span> / 100. Remaining: <span id="remaining-seats">—</span> / 100.</li>
    </ul>
    <div class="actions">
      <a class="btn" href="${buyHref}">Buy Now — $${FOUNDING_OFFER.priceUsd} with Polar</a>
      <a class="btn btn-secondary" href="/signup">Create a free account</a>
    </div>
    <p class="muted small" style="margin-top:12px">${checkoutLine} One-time payment. No auto-renewal. Instant automatic workspace activation after confirmed payment via Polar. A submitted claim alone never grants access. Prices are in USD and exclude any taxes your jurisdiction may require.</p>
  </article>`;
}

function landingBody(env, request) {
  const buyHref = (typeof request?.headers?.get === "function" && request.headers.get("cookie")?.includes("__Host-sid=")) ? "/app#/billing" : "/login?next=%2Fapp%23%2Fbilling";
  return `
<style>
:root{color-scheme:light;--bg:#f8fafc;--bg-soft:#ffffff;--card:#ffffff;--line:#e2e8f0;--line-soft:#eef2f7;--text:#0f172a;--muted:#475569;--accent:#7c3aed;--accent-strong:#6d28d9;--ok:#059669;--warn:#b45309;--danger:#dc2626;--info:#2563eb}
body{background:var(--bg);color:var(--text)}
.site-header{background:rgba(255,255,255,.92);border-bottom-color:var(--line)}
.nav a{color:var(--muted)}
.btn-secondary{background:#ffffff;border-color:#cbd5e1;color:var(--text)}
.btn-secondary:hover{background:#f1f5f9}
.btn-ghost{color:var(--muted)}
.card{box-shadow:0 1px 3px rgba(15,23,42,.08)}
details{background:#ffffff}
img.screenshot{border:1px solid var(--line);border-radius:10px}
</style>
<section class="hero"><div class="container">
  <p class="eyebrow">AI Business Growth Agent</p>
  <h1>Get 6 AI Agents That Find, Verify, and Pitch Your B2B Prospects — Automatically.</h1>
  <p class="lead">ScaleFlow discovers real B2B companies, verifies decision-maker emails, qualifies leads, drafts personalized outreach, and manages follow-ups from one autonomous workspace.</p>
  <div class="actions">
    <a class="btn" href="${buyHref}">Claim Founding 100 ($149 for 365 days)</a>
    <a class="btn btn-secondary" href="#meta-proof-detail">See How This Engine Works ↓</a>
  </div>
  <p class="muted small" style="margin-top:18px">B2B market research and prospect organization. AI-assisted drafting with mandatory human approval until you enable auto-send. No guaranteed leads, sales, or revenue. Outreach sending is enabled only for verified, permitted addresses within the global 100 emails/day ceiling. AI agents run on Cloudflare Workers AI when the deployment binding is enabled. Founding 100 annual access is USD 149 one-time for 365 days with Polar checkout.</p>
</div></section>

<section class="section" id="meta-proof-detail"><div class="container">
  <div class="section-head"><h2>You Are Seeing the Product Working Live</h2><p class="muted">Instead of asking you to trust a demo video, we used ScaleFlow to reach you.</p></div>
  <p>Here is what happened before you opened this page:</p>
  <ol class="plan-list">
    <li>Discovery Agent identified your company from lawful public business sources.</li>
    <li>Verification Agent validated your email syntax, domain, and MX records.</li>
    <li>Qualification Agent scored your business fit for B2B growth automation.</li>
    <li>Personalization Agent drafted a tailored message referencing your company and industry.</li>
  </ol>
  <div class="actions" style="margin-top:12px"><a class="btn" href="${buyHref}">Run This Engine for My Company — $149 One-Time</a></div>
</div></section>

<section class="section" id="workflow"><div class="container">
  <div class="section-head"><h2>Autonomous B2B Growth in 3 Steps</h2><p class="muted">Discovery, verification, and personalized outreach.</p></div>
  <div class="grid grid-3">
    <article class="card"><h3>Step 1 — Discover &amp; Verify</h3><p>Find real B2B companies across the US, UK, Canada, and Australia. Verify emails, filter duplicates, and reject risky or unverified addresses automatically.</p></article>
    <article class="card"><h3>Step 2 — Qualify &amp; Personalize</h3><p>AI scores every prospect for business fit and drafts personalized outreach with your value proposition, pricing, and compliance controls.</p></article>
    <article class="card"><h3>Step 3 — Send, Follow Up &amp; Convert</h3><p>Approve or automate sending within safe limits (100 emails/day global ceiling), handle replies, stop follow-ups on opt-out, and activate paid customers automatically.</p></article>
  </div>
</div></section>

<section class="section" id="pricing"><div class="container">
  <div class="section-head"><h2>Founding 100 Offer — Lock 365 Days Before Price Changes</h2><p class="muted">${billingStatus(env).message}</p></div>
  ${foundingOfferCard(env, request)}
  <p class="muted small" style="margin-top:16px">Monthly plan prices are reference limits, not an active monthly billing offer. New workspaces start on Starter limits. See <a href="/pricing">pricing details</a>.</p>
</div></section>

<section class="section" id="risk"><div class="container">
  <div class="section-head"><h2>Simple, Transparent, Zero Auto-Renewal</h2></div>
  <ul class="plan-list">
    <li>One-time payment: Pay $149 once for 365 days of access.</li>
    <li>No automatic renewal: Your card will not be charged again unless you choose to renew later.</li>
    <li>Instant activation: After verified payment via Polar Checkout, your workspace activates automatically.</li>
    <li>Regular pricing after 100 seats: New customers after the first 100 verified companies pay $999/month.</li>
    <li>Compliance built-in: Global 100 emails/day cap, opt-out handling, suppression lists, and human control switches.</li>
  </ul>
</div></section>

<section class="section" id="live-stats"><div class="container">
  <div class="section-head"><h2>Built for Real Operations, Not Simulated Dashboards</h2></div>
  <div class="grid grid-3">
    <article class="card"><div class="price" id="stat-prospects">—</div><p class="muted small">Prospects Discovered</p></article>
    <article class="card"><div class="price" id="stat-emails">—</div><p class="muted small">Emails Verified</p></article>
    <article class="card"><div class="price" id="stat-agent-runs">—</div><p class="muted small">AI Agent Runs Completed</p></article>
  </div>
  <p class="muted small" style="margin-top:12px">Global daily sending ceiling: 100 emails/day.</p>
</div></section>

<section class="section" id="live-previews"><div class="container">
  <div class="section-head"><h2>Live Product Previews</h2><p class="muted">Real screenshots from a ScaleFlow workspace.</p></div>
  <div class="grid grid-2">
    <figure class="card"><img class="screenshot" src="${SCREENSHOTS.agents}" alt="AI agents workflow" loading="lazy"><figcaption class="muted small" style="margin-top:8px">Six AI agents plan and run discovery, verification, qualification, personalization, and follow-up.</figcaption></figure>
    <figure class="card"><img class="screenshot" src="${SCREENSHOTS.leads}" alt="Discovery and leads" loading="lazy"><figcaption class="muted small" style="margin-top:8px">Discovered and qualified leads with scores, sources, and verification status.</figcaption></figure>
    <figure class="card"><img class="screenshot" src="${SCREENSHOTS.campaigns}" alt="Personalized email preview" loading="lazy"><figcaption class="muted small" style="margin-top:8px">A personalized email draft generated from a real prospect and ready for review.</figcaption></figure>
    <figure class="card"><img class="screenshot" src="${SCREENSHOTS.reports}" alt="Analytics funnel" loading="lazy"><figcaption class="muted small" style="margin-top:8px">Funnel metrics from imported to converted, with no fabricated data.</figcaption></figure>
    <figure class="card"><img class="screenshot" src="${SCREENSHOTS.billing}" alt="Polar checkout and activation" loading="lazy"><figcaption class="muted small" style="margin-top:8px">Founding 100 checkout and automatic activation after Polar confirms payment.</figcaption></figure>
  </div>
</div></section>

<section class="section" id="faq"><div class="container">
  <div class="section-head"><h2>Frequently Asked Questions</h2></div>
  <div class="prose">
    <details open><summary>Why is Founding 100 priced at $149?</summary><p>The first 100 verified companies lock 365 days of full access for a one-time $149 payment. After the first 100 seats are claimed, standard pricing is $999/month.</p></details>
    <details><summary>Is there an automatic renewal?</summary><p>No. Founding 100 is a one-time payment for 365 days. There is no automatic recurring charge on this offer.</p></details>
    <details><summary>What happens right after I pay?</summary><p>Polar verifies your payment securely and activates your ScaleFlow workspace automatically for 365 days.</p></details>
    <details><summary>How does ScaleFlow avoid spam and compliance issues?</summary><p>Every campaign enforces a global 100 emails/day ceiling, verifies email validity, includes a lawful-basis notice, provides one-click unsubscribe links, and stops follow-ups immediately on reply or opt-out.</p></details>
    <details><summary>Can I control or pause outreach?</summary><p>Yes. You have access to Training Mode, Auto-Send controls, daily limits, and a one-click Panic Button to stop all sending immediately.</p></details>
  </div>
</div></section>

<section class="section" id="final-cta"><div class="container" style="text-align:center">
  <h2>Claim One of the Last Founding 100 Seats at $149</h2>
  <p class="lead">Lock 365 days of autonomous B2B prospect discovery, verification, personalization, and compliant follow-up before regular $999/month pricing begins.</p>
  <div class="actions" style="justify-content:center"><a class="btn" href="${buyHref}">Claim Your Founding 100 Seat — $149 One-Time</a></div>
</div></section>`;
}

function pricingBody(env, request) {
  return `<section class="hero"><div class="container">
    <p class="eyebrow">Pricing</p>
    <h1>Plans that scale with your workspace</h1>
    <p class="lead">Start with a free account, or buy Founding 100 annual access for USD 149 one-time.</p>
  </div></section>
  <section class="section"><div class="container">
    <p class="muted">${billingStatus(env).message}</p>
    ${foundingOfferCard(env, request)}
    <h2 style="margin-top:32px">Monthly plan limits (reference)</h2>
    <div class="grid grid-3">${planCards()}</div>
    <div class="card" style="margin-top:24px">
      <h3>What every plan includes</h3>
      <ul class="plan-list">
        <li>Multi-tenant workspace with owner, admin, member, and viewer roles</li>
        <li>Prospect provenance, deduplication, suppression, and CSV export</li>
        <li>Deterministic scoring, draft-only campaigns, and human approval</li>
        <li>Reply logging, opt-out suppression, follow-up queue, and funnel reports</li>
        <li>Server-side monthly usage metering with a visible reset date</li>
      </ul>
    </div>
    <h2 style="margin-top:32px">Billing questions</h2>
    <div class="prose">
      <details open><summary>How is a payment verified?</summary><p>Founding 100 uses Polar Checkout. You pay USD 149.00 through Polar Checkout. Your seat and 365-day access activate automatically after Polar confirms the payment through the signature-verified webhook. A browser redirect alone never grants access.</p></details>
      <details><summary>Does Founding 100 renew automatically?</summary><p>No. It is a one-time payment for 365 days with no auto-renew. When it expires, the workspace returns to its stored plan (Starter by default).</p></details>
      <details><summary>What happens when I reach a plan limit?</summary><p>New prospect imports, outreach drafts, reports, and AI agent runs are blocked with a clear message when the monthly limit is reached. Existing data stays readable and exportable. A Founding 100 purchase grants Agency-level limits for 365 days.</p></details>
      <details><summary>What if a payment is refunded or reversed?</summary><p>If a verified payment is refunded, reversed, or disputed, the seat is released for another buyer, the paid invoice is marked void, and the Founding access ends. Contact support for refund requests before filing a dispute.</p></details>
      <details><summary>What is the difference between $149 and $999/month?</summary><p>$149 is a founding offer for the first 100 companies only, for 365 days. After that, regular pricing is $999/month.</p></details>
    </div>
  </div></section>`;
}

function faqBody() {
  return `<section class="hero"><div class="container">
    <p class="eyebrow">FAQ</p><h1>Questions and clear answers</h1>
    <p class="lead">How the product works today, what is not enabled yet, and how your data is handled.</p>
  </div></section>
  <section class="section"><div class="container prose">
    <details open><summary>Is the product ready for paying customers?</summary><p>The workspace, authentication, multi-tenant isolation, prospects, draft campaigns, reply suppression, follow-ups, reporting, admin controls, and the Founding 100 payment claim flow are implemented. AI agents use Cloudflare Workers AI when the deployment binding is enabled. Outbound outreach sending remains disabled. Account email delivery depends on an operator-approved provider, and Founding 100 payments are confirmed automatically through Polar webhooks.</p></details>
    <details><summary>How is my workspace data isolated?</summary><p>Every customer query resolves your identity from a signed session cookie plus an active membership record, then filters SQL by your workspace ID. Requests for other workspaces return a generic not-found response.</p></details>
    <details><summary>What happens when a prospect opts out?</summary><p>Any reply with opt-out language suppresses the contact immediately. Suppression overrides every draft, follow-up, and future import for that workspace, and suppressed contacts cannot be re-added.</p></details>
    <details><summary>What data do you collect?</summary><p>Your account email, a salted password hash, workspace records you create, usage counters, and security audit records. See the <a href="/privacy">privacy policy</a> for details.</p></details>
    <details><summary>How do I contact support?</summary><p>Use the <a href="/contact">contact page</a> to open a support request.</p></details>
  </div></section>`;
}

function privacyBody() {
  return `<section class="hero"><div class="container">
    <p class="eyebrow">Legal</p><h1>Privacy policy</h1>
    <p class="lead">Last updated: 21 December 2026</p>
  </div></section>
  <section class="section"><div class="container prose">
    <h2>What we collect</h2>
    <ul>
      <li><strong>Account data:</strong> your email address, a salted password hash (never the plain password), and account verification status.</li>
      <li><strong>Workspace data:</strong> organization name, settings, memberships, invitations, prospects and their provenance, notes, tasks, campaigns, drafts, replies, and suppression records that you or your workspace members create.</li>
      <li><strong>Usage and audit data:</strong> monthly usage counters and audit records of authentication, membership, invitation, export, outreach, and administration actions.</li>
      <li><strong>Technical data:</strong> session records stored server-side as hashes and rate-limit counters. We do not use advertising trackers or third-party analytics scripts.</li>
    </ul>
    <h2>How we use it</h2>
    <p>We use this data only to provide the service: authenticate you, isolate your workspace, meter plan usage, keep security audit records, and comply with legal obligations. We do not sell personal data.</p>
    <h2>Third parties</h2>
    <p>The service is hosted on Cloudflare Workers, D1, KV, Durable Objects, and Cloudflare Workers AI. AI agent requests send only workspace facts you supplied (business profile, aggregate counts, and up to five eligible company summaries without email addresses) and text you paste for extraction to Workers AI for processing; results are stored in your workspace. Payments for the Founding 100 offer are made through Polar; we store the transaction ID, seat, amount, status, and invoice record, and do not receive your card or bank details. Transactional account email uses an operator-configured email provider when enabled. No third-party analytics or advertising trackers are used.</p>
    <h2>Cookies</h2>
    <p>We use two strictly necessary cookies: <code>__Host-sid</code> (HttpOnly session cookie) and <code>__Host-csrf</code> (cross-site request forgery protection token). Both are Secure and host-only. We do not use marketing or analytics cookies.</p>
    <h2>Your choices</h2>
    <p>Workspace owners and admins can export workspace data from Workspace settings. Any user can export their account data and delete their account. Deleting an account removes your personal data and owned workspace data, except minimal security audit records retained without your user identifier. Accounts with payment records (for example a verified Founding 100 purchase) cannot be deleted in-app because payment and invoice records must be kept for accounting and tax obligations; contact support to delete such an account.</p>
    <h2>Prospect data</h2>
    <p>Customers are responsible for having a lawful basis to store and use prospect data. The product requires source, source URL, collection time, lawful basis, and contact permission status for every imported prospect, and provides suppression and deletion controls.</p>
    <h2>Contact</h2>
    <p>For privacy requests, use the <a href="/contact">contact page</a>.</p>
  </div></section>`;
}

function termsBody() {
  return `<section class="hero"><div class="container">
    <p class="eyebrow">Legal</p><h1>Terms of service</h1>
    <p class="lead">Last updated: 21 December 2026</p>
  </div></section>
  <section class="section"><div class="container prose">
    <h2>1. Service</h2>
    <p>AI Business Growth Agent provides a workspace to organize business prospects, assess fit from explicit evidence, draft human-reviewed outreach, handle replies and opt-outs, plan follow-ups, and review funnel reports.</p>
    <h2>2. No guaranteed results</h2>
    <p>The service helps you organize and review prospecting work. It does not promise or guarantee leads, sales, revenue, or replies. Scores and recommendations are advisory prioritization only.</p>
    <h2>3. Acceptable use</h2>
    <ul>
      <li>You must have a lawful basis for storing and using prospect data in your jurisdiction.</li>
      <li>Do not scrape sources that prohibit it, bypass logins, paywalls, rate limits, or access controls, or import purchased or unlawfully collected contact lists.</li>
      <li>Do not send unsolicited bulk messages or ignore opt-out and suppression requests.</li>
      <li>Do not attempt to access another workspace's data or probe the service for vulnerabilities outside responsible disclosure.</li>
    </ul>
    <h2>4. Accounts and security</h2>
    <p>You are responsible for keeping your password and session secure and for the actions of members you invite. Workspace owners and admins manage roles, invitations, and workspace settings.</p>
    <h2>5. Founding 100 offer and billing</h2>
    <p>The Founding 100 annual offer is USD 149 paid once through Polar Checkout for 365 days of access from the confirmed payment time, limited to the first 100 companies with confirmed payments, with no auto-renew. Access is granted only after Polar confirms the payment. If a verified payment is refunded, reversed, or disputed, the seat is released and access ends. Monthly Starter, Pro, and Agency prices are reference limits; self-serve monthly billing is not enabled. Prices exclude taxes that may apply in your jurisdiction.</p>
    <h2>5a. AI outputs</h2>
    <p>AI agents produce advisory analysis, strategy, extraction previews, and draft copy using Cloudflare Workers AI. Outputs are validated by the server but may contain mistakes. You must review every output before use. AI outputs do not authorize or send outreach, and the service does not guarantee any business result.</p>
    <h2>6. Availability and changes</h2>
    <p>The service is provided as available without warranties of uninterrupted operation. We may update these terms and will change the date above when we do.</p>
    <h2>7. Limitation of liability</h2>
    <p>To the extent permitted by law, the service is not liable for indirect or consequential losses, lost profits, or business results arising from use of the service.</p>
    <h2>8. Contact</h2>
    <p>Questions about these terms can be sent through the <a href="/contact">contact page</a>.</p>
  </div></section>`;
}

function contactBody() {
  return `<section class="hero"><div class="container">
    <p class="eyebrow">ScaleFlow Support</p><h1>How can we help?</h1>
    <p class="lead">Contact our support team about your account, billing, product questions, privacy requests, or a technical issue. We aim to make it easy to reach a real support inbox.</p>
    <div class="actions"><a class="btn" href="${SUPPORT_URL}">Email ScaleFlow Support</a></div>
    <p class="muted small" style="margin-top:14px">Support email: <a href="mailto:support@scaleflow2027.online">support@scaleflow2027.online</a></p>
  </div></section>
  <section class="section"><div class="container prose">
    <h2>What to include</h2>
    <p>Tell us which page or feature you were using and describe what happened. If relevant, include your workspace name and a request ID. Never email passwords, session tokens, API keys, payment-card details, or prospect personal data.</p>
    <h2>Privacy and security</h2>
    <p>For account export or deletion, use Workspace settings. For other privacy requests or responsible vulnerability reports, email the support address above. Do not test against other customers' workspaces or data.</p>
    <h2>Response expectations</h2>
    <p>We review incoming support messages on business days. A message sent from your email app will be delivered to our support inbox; replies will come from the support team.</p>
  </div></section>`;
}

function authPage({ title, description, body }) {
  return `<!doctype html>
<html lang="en">
<head>
${GTM_HEAD}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="description" content="${description}">
<title>${title} — AI Business Growth Agent</title>
<link rel="stylesheet" href="/assets/site.css?v=ga10">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<script src="/assets/app.js?v=ga10" defer></script>
<script src="/assets/chat.js?v=ga10" defer></script>
</head>
<body>${GTM_NOSCRIPT}
<a class="skip-link" href="#main">Skip to content</a>
${publicHeader()}
<main id="main" class="auth-wrap">${body}</main>
${publicFooter()}
</body>
</html>`;
}

function loginPage() {
  return authPage({
    title: "Sign in",
    description: "Sign in to your AI Business Growth Agent workspace.",
    body: `<div class="card auth-card" data-page="login">
      <h1 style="font-size:26px">Sign in</h1>
      <p class="muted">Access your workspace.</p>
      <div id="form-message" role="status" aria-live="polite"></div>
      <form id="login-form" class="form-grid" novalidate>
        <div class="field"><label for="login-email">Email</label><input id="login-email" name="email" type="email" autocomplete="email" required><span class="error" data-error-for="email"></span></div>
        <div class="field"><label for="login-password">Password</label><input id="login-password" name="password" type="password" autocomplete="current-password" required><span class="error" data-error-for="password"></span></div>
        <button class="btn" type="submit">Sign in</button>
      </form>
      <p class="muted small" style="margin-top:14px"><a href="/forgot-password">Forgot your password?</a> &middot; <a href="/signup">Create an account</a></p>
    </div>`
  });
}

function signupPage() {
  return authPage({
    title: "Create account",
    description: "Create an AI Business Growth Agent workspace.",
    body: `<div class="card auth-card" data-page="signup">
      <h1 style="font-size:26px">Create your workspace</h1>
      <p class="muted">Start with a free trial on Starter limits. Billing is not configured and no payment is collected.</p>
      <div id="form-message" role="status" aria-live="polite"></div>
      <form id="signup-form" class="form-grid" novalidate>
        <div class="field"><label for="signup-org">Workspace name</label><input id="signup-org" name="organizationName" type="text" maxlength="160" autocomplete="organization" placeholder="My workspace"></div>
        <div class="field"><label for="signup-email">Email</label><input id="signup-email" name="email" type="email" autocomplete="email" required><span class="error" data-error-for="email"></span></div>
        <div class="field"><label for="signup-password">Password</label><input id="signup-password" name="password" type="password" autocomplete="new-password" minlength="12" required><span class="hint">At least 12 characters.</span><span class="error" data-error-for="password"></span></div>
        <button class="btn" type="submit">Create account</button>
      </form>
      <p class="muted small" style="margin-top:14px">By signing up you agree to our <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>. Already registered? <a href="/login">Sign in</a>.</p>
    </div>`
  });
}

function forgotPage() {
  return authPage({
    title: "Reset password",
    description: "Request a password reset link.",
    body: `<div class="card auth-card" data-page="forgot">
      <h1 style="font-size:26px">Reset your password</h1>
      <p class="muted">Enter your account email. If the account exists and email delivery is configured, a single-use link will be sent.</p>
      <div id="form-message" role="status" aria-live="polite"></div>
      <form id="forgot-form" class="form-grid" novalidate>
        <div class="field"><label for="forgot-email">Email</label><input id="forgot-email" name="email" type="email" autocomplete="email" required></div>
        <button class="btn" type="submit">Send reset link</button>
      </form>
      <p class="muted small" style="margin-top:14px"><a href="/login">Back to sign in</a></p>
    </div>`
  });
}

function resetPage() {
  return authPage({
    title: "Choose a new password",
    description: "Set a new password using a reset link.",
    body: `<div class="card auth-card" data-page="reset">
      <h1 style="font-size:26px">Choose a new password</h1>
      <p class="muted">Reset links are single-use and expire after 30 minutes.</p>
      <div id="form-message" role="status" aria-live="polite"></div>
      <form id="reset-form" class="form-grid" novalidate>
        <div class="field"><label for="reset-password">New password</label><input id="reset-password" name="password" type="password" autocomplete="new-password" minlength="12" required><span class="hint">At least 12 characters.</span></div>
        <button class="btn" type="submit">Update password</button>
      </form>
      <p class="muted small" style="margin-top:14px"><a href="/login">Back to sign in</a></p>
    </div>`
  });
}

function verifyPage() {
  return authPage({
    title: "Verify email",
    description: "Verify your account email address.",
    body: `<div class="card auth-card" data-page="verify">
      <h1 style="font-size:26px">Verify your email</h1>
      <div id="form-message" role="status" aria-live="polite"></div>
      <form id="verify-form" class="form-grid">
        <button class="btn" type="submit">Confirm email address</button>
      </form>
      <p class="muted small" style="margin-top:14px"><a href="/app">Go to workspace</a></p>
    </div>`
  });
}

function invitePage() {
  return authPage({
    title: "Workspace invitation",
    description: "Accept a workspace invitation.",
    body: `<div class="card auth-card" data-page="invite">
      <h1 style="font-size:26px">Workspace invitation</h1>
      <div id="invite-preview" class="muted">Checking invitation…</div>
      <div id="form-message" role="status" aria-live="polite"></div>
      <div id="invite-actions" class="stack" style="margin-top:12px"></div>
    </div>`
  });
}

const APP_NAV_ICONS = {
  home: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M3 10.8 12 3.5l9 7.3'/><path d='M5.2 9.6V20.5h13.6V9.6'/><path d='M9.7 20.5v-5.8h4.6v5.8'/></svg>",
  users: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><circle cx='9' cy='8' r='3.2'/><path d='M2.8 20c.6-3.4 3-5.2 6.2-5.2s5.6 1.8 6.2 5.2'/><path d='M16.3 5.2a3.1 3.1 0 0 1 0 6'/><path d='M17.8 14.7c2 .5 3.3 2.1 3.8 4.5'/></svg>",
  chat: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M4 5.5h16v11H10l-4.5 3.5v-3.5H4z'/></svg>",
  funnel: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M3.5 5h17l-6.5 7.5v5.5l-4 2v-7.5z'/></svg>",
  calendar: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><rect x='3.5' y='5' width='17' height='15.5' rx='2.5'/><path d='M3.5 9.5h17'/><path d='M8 3v4M16 3v4'/><path d='m9 14.5 2.2 2.2 4-4.2'/></svg>",
  chart: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M4 4v16h16'/><path d='M8 16v-5M12 16V8M16 16v-8M20 16V6'/></svg>",
  zap: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M13 2.5 4.5 13.5H11l-1 8 8.5-11H12z'/></svg>",
  card: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><circle cx='12' cy='12' r='8.5'/><path d='M12 6.5v11'/><path d='M15 9.2c-.6-1.1-1.7-1.7-3-1.7-1.8 0-3 1-3 2.3 0 1.5 1.3 2 3 2.3 1.9.3 3.2.9 3.2 2.5 0 1.4-1.3 2.4-3.2 2.4-1.5 0-2.7-.7-3.3-1.9'/></svg>",
  gear: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><circle cx='12' cy='12' r='3.2'/><path d='M12 2.8v2.4M12 18.8v2.4M4.6 7.2l2 1.2M17.4 15.6l2 1.2M4.6 16.8l2-1.2M17.4 8.4l2-1.2M2.8 12h2.4M18.8 12h2.4'/></svg>"
};

function appPage() {
  const nav = [
    ["overview", "#/overview", "Overview", "home"],
    ["prospects", "#/prospects", "Leads", "users"],
    ["inbox", "#/inbox", "Conversations", "chat"],
    ["campaigns", "#/campaigns", "Campaigns", "funnel"],
    ["tasks", "#/tasks", "Follow-ups", "calendar"],
    ["reports", "#/reports", "Reports", "chart"],
    ["agents", "#/agents", "AI Agents", "zap"],
    ["integrations", "#/integrations", "Integrations", "zap"],
    ["billing", "#/billing", "Billing", "card"],
    ["settings", "#/settings", "Settings", "gear"]
  ].map(([route, href, label, icon]) => `<a href="${href}" data-route="${route}">${APP_NAV_ICONS[icon]}<span>${label}</span></a>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
${GTM_HEAD}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Growth Overview — ScaleFlow workspace</title>
<link rel="stylesheet" href="/assets/site.css">
<script src="/assets/app.js" defer></script>
</head>
<body data-page="app">${GTM_NOSCRIPT}
<a class="skip-link" href="#view">Skip to content</a>
<div class="app-shell" id="app">
  <aside class="sidebar" aria-label="Workspace navigation">
    <a class="sf-brand" href="#/overview" aria-label="ScaleFlow workspace home">${LOGO_SVG}<span>SCALE<span>FLOW</span></span></a>
    <div class="sidebar-workspace"><span class="badge" id="org-badge">Workspace</span></div>
    <nav class="side-nav" aria-label="Workspace sections">${nav}</nav>
    <div class="sidebar-foot">
      <div class="who" id="who">&nbsp;</div>
      <button class="btn btn-secondary btn-small" id="logout-btn" type="button">Sign out</button>
    </div>
  </aside>
  <div class="app-content">
    <div id="global-banner"></div>
    <main class="main" id="view" tabindex="-1"><p class="muted">Loading workspace…</p></main>
  </div>
</div>
</body>
</html>`;
}

function adminPage() {
  return `<!doctype html>
<html lang="en">
<head>
${GTM_HEAD}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Platform administration — AI Business Growth Agent</title>
<link rel="stylesheet" href="/assets/site.css?v=ga10">
<script src="/assets/admin.js?v=ga9" defer></script>
</head>
<body data-page="admin">${GTM_NOSCRIPT}
<a class="skip-link" href="#admin-main">Skip to content</a>
<header class="topbar">
  <span class="brand">AI Business Growth Agent &middot; Administration</span>
  <span class="spacer"></span>
  <a class="btn btn-ghost btn-small" href="/">Public site</a>
</header>
<main class="main" id="admin-main" style="max-width:1120px;margin:0 auto">
  <h1>Platform administration</h1>
  <p class="muted">Owner-only controls. Enter the platform admin key. It is kept only in this browser tab's session storage and is sent in the request header, never in a URL.</p>
  <div id="admin-message" role="status" aria-live="polite"></div>
  <div class="panel" style="margin-bottom:16px">
    <form id="admin-key-form" class="inline-form" novalidate>
      <div class="field"><label for="admin-key">Admin API key</label><input id="admin-key" type="password" autocomplete="off" required></div>
      <button class="btn" type="submit">Connect</button>
      <button class="btn btn-secondary" id="admin-disconnect" type="button">Disconnect</button>
    </form>
  </div>
  <div class="tabs" id="admin-tabs" role="tablist">
    <button type="button" data-tab="dashboard" class="active">Dashboard</button>
    <button type="button" data-tab="overview">Overview</button>
    <button type="button" data-tab="discovery">Discovery</button>
    <button type="button" data-tab="leads">Leads</button>
    <button type="button" data-tab="verification">Verification</button>
    <button type="button" data-tab="qualification">Qualification</button>
    <button type="button" data-tab="emailgen">Email generation</button>
    <button type="button" data-tab="campaigns">Campaigns</button>
    <button type="button" data-tab="sending">Sending queue</button>
    <button type="button" data-tab="inbox">Inbox</button>
    <button type="button" data-tab="followups">Follow-ups</button>
    <button type="button" data-tab="analytics">Analytics</button>
    <button type="button" data-tab="aiagents">AI agents</button>
    <button type="button" data-tab="organizations">Organizations</button>
    <button type="button" data-tab="users">Users</button>
    <button type="button" data-tab="integrations">Integrations</button>
    <button type="button" data-tab="billing">Billing</button>
    <button type="button" data-tab="audit">Audit logs</button>
    <button type="button" data-tab="settings">Settings</button>
  </div>
  <section id="admin-content" aria-live="polite"><p class="muted">Connect with the admin key to view platform data.</p></section>
</main>
</body>
</html>`;
}

const PUBLIC_ROUTES = {
  "/": { title: "Get 6 AI Agents", description: "ScaleFlow discovers, verifies, qualifies, and pitches B2B prospects automatically.", body: landingBody },
  "/offer": { title: "Founding 100 Offer", description: "Founding 100 annual access for USD 149 one-time.", body: landingBody },
  "/founding-100": { title: "Founding 100 Offer", description: "Founding 100 annual access for USD 149 one-time.", body: landingBody },
  "/pricing": { title: "Pricing", description: "Founding 100 annual access and plan limits for AI Business Growth Agent.", body: pricingBody },
  "/faq": { title: "FAQ", description: "Frequently asked questions about AI Business Growth Agent.", body: faqBody },
  "/privacy": { title: "Privacy policy", description: "How AI Business Growth Agent handles your data.", body: privacyBody },
  "/terms": { title: "Terms of service", description: "Terms of service for AI Business Growth Agent.", body: termsBody },
  "/contact": { title: "Contact and support", description: "Contact and support for AI Business Growth Agent.", body: contactBody }
};

const AUTH_ROUTES = {
  "/login": loginPage,
  "/signup": signupPage,
  "/forgot-password": forgotPage,
  "/reset": resetPage,
  "/verify": verifyPage,
  "/invite": invitePage
};

/** Render a GET/HEAD page route. Returns null when the path is not a page. */
const ALIAS_REDIRECTS = {
  "/get-started": "/signup",
  "/start": "/signup",
  "/signin": "/login",
  "/sign-in": "/login",
  "/sign-up": "/signup",
  "/register": "/signup",
  "/app/billing": "/app#/billing",
  "/billing": "/login?next=%2Fapp%23%2Fbilling"
};

export function handlePage(request, env, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;

  if (Object.hasOwn(ALIAS_REDIRECTS, path)) {
    return redirect(ALIAS_REDIRECTS[path]);
  }

  if (Object.hasOwn(PUBLIC_ROUTES, path)) {
    const route = PUBLIC_ROUTES[path];
    const html = publicPage({ title: route.title, description: route.description, body: route.body(env, request) });
    return htmlResponse(request, html, 200, { "cache-control": path === "/" ? "public, max-age=300" : "no-store" });
  }
  if (Object.hasOwn(AUTH_ROUTES, path)) {
    const response = htmlResponse(request, AUTH_ROUTES[path](), 200);
    const csrf = csrfCookieIfMissing(request);
    return csrf ? withSetCookies(response, [csrf]) : response;
  }
  if (path === "/app") {
    // Redirect before rendering when no session cookie is present; the SPA re-checks via /api/me.
    const hasSession = typeof request.headers.get("cookie") === "string" && request.headers.get("cookie").includes("__Host-sid=");
    if (!hasSession) return redirect("/login");
    const response = htmlResponse(request, appPage(), 200, { "x-robots-tag": "noindex" });
    const csrf = csrfCookieIfMissing(request);
    return csrf ? withSetCookies(response, [csrf]) : response;
  }
  if (path === "/admin") {
    return htmlResponse(request, adminPage(), 200, { "x-robots-tag": "noindex" });
  }
  return null;
}
