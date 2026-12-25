import { htmlResponse, withSetCookies, redirect } from "../http.js";
import { csrfCookieIfMissing } from "../session-guard.js";
import { PLAN_CATALOG, FOUNDING_OFFER, billingStatus, publicPlanCatalog } from "../plan-catalog.js";
import { SCREENSHOTS } from "./screenshots.js";

const SUPPORT_URL = "mailto:support@scaleflow2027.online?subject=ScaleFlow%20Support%20Request";

function publicHeader() {
  return `<header class="site-header"><div class="container nav-wrap">
  <a class="brand" href="/">SCALEFLOW</a>
  <nav class="nav" aria-label="Main navigation">
    <a href="/#platform">Features</a>
    <a href="/#how-it-works">Workflow</a>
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
    <a href="/#platform">Features</a>
    <a href="/pricing">Pricing</a>
    <a href="/faq">FAQ</a>
    <a href="/privacy">Privacy policy</a>
    <a href="/terms">Terms of service</a>
    <a href="/contact">Contact &amp; support</a>
    <a href="/login">Sign in</a>
  </div>
  <p>SCALEFLOW is an AI-assisted B2B growth workspace for prospect research, qualification, human-reviewed outreach, conversations and follow-ups. Product capabilities depend on configured integrations and permissions. No leads, sales or revenue are guaranteed. The Founding 100 offer is USD 149 one-time for 365 days, with activation after verified Polar payment.</p>
  <p>&copy; 2026 SCALEFLOW. All rights reserved.</p>
</div></footer>`;
}

function publicPage({ title, description, body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${description}">
<meta name="theme-color" content="#080d18">\n<meta property="og:type" content="website">\n<meta property="og:site_name" content="SCALEFLOW">\n<meta property="og:title" content="${title} — SCALEFLOW">\n<meta property="og:description" content="${description}">\n<meta name="twitter:card" content="summary_large_image">\n<title>${title} — SCALEFLOW</title>
<link rel="stylesheet" href="/assets/site.css">
<script src="/assets/app.js" defer></script>
</head>
<body>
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
  const billing = billingStatus(env);
  return `
<section class="sf-hero">
  <div class="container sf-hero-grid">
    <div class="sf-hero-copy">
      <p class="sf-kicker"><span class="sf-kicker-dot"></span> THE AI-POWERED GROWTH WORKSPACE</p>
      <h1>Make your next customer <span>easier to find.</span></h1>
      <p class="sf-hero-lead">SCALEFLOW brings prospect research, lead qualification, personalized outreach, conversations and follow-ups into one focused workspace — so your team can spend less time coordinating work and more time building customer relationships.</p>
      <div class="actions sf-hero-actions">
        <a class="btn sf-btn-primary" href="/signup">Start with a free account <span aria-hidden="true">→</span></a>
        <a class="btn btn-secondary sf-btn-secondary" href="#how-it-works">Explore the workflow</a>
      </div>
      <div class="sf-trust-row">
        <span><i class="sf-check">✓</i> Source-aware prospect records</span>
        <span><i class="sf-check">✓</i> Human-reviewed outreach</span>
        <span><i class="sf-check">✓</i> Clear activity history</span>
      </div>
    </div>
    <div class="sf-hero-visual" aria-label="Illustrative SCALEFLOW workspace preview">
      <div class="sf-orbit sf-orbit-one"></div><div class="sf-orbit sf-orbit-two"></div>
      <div class="sf-window">
        <div class="sf-window-top"><div class="sf-window-dots"><i></i><i></i><i></i></div><span> S C A L E F L O W </span><span class="sf-live"><i></i> WORKSPACE PREVIEW</span></div>
        <div class="sf-window-body">
          <div class="sf-preview-sidebar"><b>Overview</b><span>Prospects</span><span>Campaigns</span><span>Conversations</span><span>AI Agents</span></div>
          <div class="sf-preview-main">
            <div class="sf-preview-title"><div><small>YOUR GROWTH WORKSPACE</small><strong>Good morning.</strong></div><span class="sf-preview-avatar">SF</span></div>
            <div class="sf-preview-metrics"><div><small>Prospects</small><b>—</b><em>Workspace data</em></div><div><small>Qualified</small><b>—</b><em>Evidence-based</em></div><div><small>Follow-ups</small><b>—</b><em>Next actions</em></div></div>
            <div class="sf-preview-panel"><div class="sf-preview-panel-head"><b>Growth workflow</b><small>ILLUSTRATIVE</small></div>
              <div class="sf-preview-step"><i>01</i><span><b>Discover companies</b><small>Research from permitted sources</small></span><em>Ready</em></div>
              <div class="sf-preview-step"><i>02</i><span><b>Qualify prospects</b><small>Review fit and source evidence</small></span><em>Review</em></div>
              <div class="sf-preview-step"><i>03</i><span><b>Prepare outreach</b><small>Personalized drafts for approval</small></span><em>Approval</em></div>
              <div class="sf-preview-step"><i>04</i><span><b>Manage conversations</b><small>Replies, opt-outs and follow-ups</small></span><em>Track</em></div>
            </div>
            <div class="sf-preview-foot"><span><i></i> Your data stays in your workspace</span><span>CONTROLLED BY YOU</span></div>
          </div>
        </div>
      </div>
      <div class="sf-float-card sf-float-top"><span class="sf-float-icon">✦</span><span><b>AI-assisted workflows</b><small>Specialized agents, one workspace</small></span></div>
      <div class="sf-float-card sf-float-bottom"><span class="sf-float-icon sf-float-green">✓</span><span><b>Human approval built in</b><small>You stay in control of outreach</small></span></div>
    </div>
  </div>
  <div class="container sf-hero-bottom"><span>BUILT FOR SMALL TEAMS AND GROWING BUSINESSES</span><span>RESEARCH · QUALIFY · ENGAGE · LEARN</span></div>
</section>

<section class="sf-proof-strip"><div class="container sf-proof-grid">
  <div><b>One workspace</b><span>From research to reporting</span></div>
  <div><b>Six AI specialists</b><span>Coordinated workflows</span></div>
  <div><b>Human in control</b><span>Review before outreach</span></div>
  <div><b>Clear provenance</b><span>Know where records came from</span></div>
</div></section>

<section class="section sf-section" id="problem"><div class="container">
  <div class="sf-section-heading"><p class="sf-kicker">GROWTH WITHOUT THE CHAOS</p><h2>Your growth process should feel connected.</h2><p class="muted">Prospecting in one tool, notes in another, follow-ups in a spreadsheet and reporting somewhere else creates friction. SCALEFLOW gives the workflow a shared home.</p></div>
  <div class="sf-pain-grid">
    <article class="sf-pain-card"><span>01</span><h3>Scattered prospect research</h3><p>Keep company details, source links and qualification notes together instead of losing context between tools.</p></article>
    <article class="sf-pain-card"><span>02</span><h3>Generic outreach</h3><p>Prepare relevant drafts from observed company information and your own offer — then review before sending.</p></article>
    <article class="sf-pain-card"><span>03</span><h3>Follow-ups that slip</h3><p>See conversations, next actions and blocked follow-ups in one place, with opt-outs respected.</p></article>
  </div>
</div></section>

<section class="section sf-section sf-dark-section" id="platform"><div class="container">
  <div class="sf-section-heading"><p class="sf-kicker">ONE CONNECTED PLATFORM</p><h2>Meet the workflow behind better customer conversations.</h2><p class="muted">SCALEFLOW connects the operational steps that help a team move from company research to thoughtful, permission-aware engagement.</p></div>
  <div class="sf-capability-grid">
    <article class="sf-capability sf-capability-featured"><div class="sf-cap-icon">⌕</div><span class="sf-cap-label">01 / DISCOVERY</span><h3>Find relevant companies</h3><p>Organize company research from permitted sources, preserve source URLs and collection context, and keep unapproved contacts out of outreach.</p><a href="/signup">Explore prospecting <span>↗</span></a></article>
    <article class="sf-capability"><div class="sf-cap-icon">◎</div><span class="sf-cap-label">02 / QUALIFICATION</span><h3>Understand fit</h3><p>Use evidence-based signals to score prospects and show where information is missing.</p></article>
    <article class="sf-capability"><div class="sf-cap-icon">✳</div><span class="sf-cap-label">03 / PERSONALIZATION</span><h3>Make messages relevant</h3><p>Prepare tailored drafts using company context and your value proposition.</p></article>
    <article class="sf-capability"><div class="sf-cap-icon">↗</div><span class="sf-cap-label">04 / CAMPAIGNS</span><h3>Keep outreach controlled</h3><p>Review, approve, pause and manage campaign activity with clear operator controls.</p></article>
    <article class="sf-capability"><div class="sf-cap-icon">↔</div><span class="sf-cap-label">05 / CONVERSATIONS</span><h3>Stay on top of replies</h3><p>Bring replies and contact status into the workflow, with suppression for opt-outs and complaints.</p></article>
    <article class="sf-capability"><div class="sf-cap-icon">◷</div><span class="sf-cap-label">06 / FOLLOW-UPS</span><h3>Know what happens next</h3><p>Track due tasks, pauses and blockers so the next step is visible to your team.</p></article>
    <article class="sf-capability"><div class="sf-cap-icon">▥</div><span class="sf-cap-label">07 / ANALYTICS</span><h3>Learn from real activity</h3><p>Review your workspace funnel and usage from actual stored records, not invented performance claims.</p></article>
    <article class="sf-capability"><div class="sf-cap-icon">⌘</div><span class="sf-cap-label">08 / AI AGENTS</span><h3>Specialists working together</h3><p>Six specialized agents support research, extraction, strategy, campaign copy and follow-up analysis.</p></article>
  </div>
</div></section>

<section class="section sf-section" id="how-it-works"><div class="container">
  <div class="sf-section-heading"><p class="sf-kicker">A CLEAR PATH FROM RESEARCH TO ACTION</p><h2>One workflow. Every step visible.</h2><p class="muted">Keep research, review and authorization separate, so your team knows what is ready and what still needs attention.</p></div>
  <div class="sf-flow">
    <article><span class="sf-flow-number">01</span><div><h3>Discover</h3><p>Bring in companies from permitted sources or your own imports. Keep source evidence with each record.</p></div><span class="sf-flow-tag">Company research</span></article>
    <article><span class="sf-flow-number">02</span><div><h3>Qualify</h3><p>Review fit signals, verify available business contact details and remove duplicates or suppressed contacts.</p></div><span class="sf-flow-tag">Evidence and fit</span></article>
    <article><span class="sf-flow-number">03</span><div><h3>Prepare</h3><p>Generate relevant message drafts based on observed facts and your offer. Review and approve before any send.</p></div><span class="sf-flow-tag">Human review</span></article>
    <article><span class="sf-flow-number">04</span><div><h3>Engage</h3><p>When outreach is enabled and approved, manage sending, replies, opt-outs and follow-up tasks.</p></div><span class="sf-flow-tag">Controlled outreach</span></article>
    <article><span class="sf-flow-number">05</span><div><h3>Improve</h3><p>Use workspace reporting to understand what happened and decide what to improve next.</p></div><span class="sf-flow-tag">Real activity</span></article>
  </div>
</div></section>

<section class="section sf-section sf-agent-section"><div class="container sf-agent-layout">
  <div><p class="sf-kicker">A SPECIALIZED AI TEAM</p><h2>More than a chatbot. A coordinated team of agents.</h2><p class="muted">SCALEFLOW's six-step AI workflow supports market analysis, prospect discovery, data extraction, growth strategy, campaign copywriting and follow-up analysis. Workflows persist step by step and can resume after interruptions.</p><a class="btn sf-btn-primary" href="/signup">Explore the workspace <span>→</span></a></div>
  <div class="sf-agent-stack">
    <div class="sf-agent-row"><i>01</i><span><b>Market analyst</b><small>Maps the market context</small></span><em>INSIGHT</em></div>
    <div class="sf-agent-row"><i>02</i><span><b>Discovery agent</b><small>Finds relevant company records</small></span><em>RESEARCH</em></div>
    <div class="sf-agent-row"><i>03</i><span><b>Data extraction agent</b><small>Structures source-backed details</small></span><em>DATA</em></div>
    <div class="sf-agent-row"><i>04</i><span><b>Growth strategist</b><small>Suggests practical next steps</small></span><em>STRATEGY</em></div>
    <div class="sf-agent-row"><i>05</i><span><b>Campaign copywriter</b><small>Prepares tailored draft messaging</small></span><em>CONTENT</em></div>
    <div class="sf-agent-row"><i>06</i><span><b>Follow-up analyst</b><small>Highlights next actions</small></span><em>FOLLOW-UP</em></div>
  </div>
</div></section>

<section class="section sf-section" id="control"><div class="container">
  <div class="sf-control-card"><div><p class="sf-kicker">CONTROL IS A FEATURE</p><h2>Automation should support your decisions — not take them away.</h2><p class="muted">SCALEFLOW keeps permissions, review and suppression at the center of the workflow. Your team can inspect the source, approve the message and pause activity when needed.</p></div>
    <ul class="sf-control-list"><li><i>✓</i> Source and collection context stored with prospect records</li><li><i>✓</i> Contact permission required before outreach</li><li><i>✓</i> Human approval before campaign sending</li><li><i>✓</i> Unsubscribe and suppression controls</li><li><i>✓</i> Workspace roles and audit history</li><li><i>✓</i> Clear usage limits and operator controls</li></ul>
  </div>
</div></section>

<section class="section sf-section sf-pricing-section" id="pricing"><div class="container">
  <div class="sf-section-heading sf-center"><p class="sf-kicker">EARLY ACCESS</p><h2>Start building a more connected growth process.</h2><p class="muted">Create an account to explore the workspace. Upgrade through the verified Founding 100 offer when you're ready.</p></div>
  ${foundingOfferCard(env, request)}
  <p class="sf-pricing-note">One-time payment. No automatic renewal. Access activates only after Polar confirms the payment. Monthly plan amounts shown elsewhere are reference limits and are not currently available for self-serve purchase.</p>
  <div class="sf-free-cta"><div><b>Not ready to purchase?</b><span>Create your workspace first and explore the available features.</span></div><a class="btn btn-secondary sf-btn-secondary" href="/signup">Create a free account <span>→</span></a></div>
</div></section>

<section class="section sf-section" id="faq"><div class="container sf-faq-layout">
  <div class="sf-section-heading"><p class="sf-kicker">GOOD QUESTIONS</p><h2>Before you get started.</h2><p class="muted">Straight answers about how SCALEFLOW works today.</p><a href="/faq" class="sf-text-link">Visit the full FAQ <span>↗</span></a></div>
  <div class="prose sf-faq">
    <details><summary>Does SCALEFLOW automatically send emails?</summary><p>Campaign sending is controlled by the operator and requires a human-approved campaign, explicit contact permission and suppression checks. The platform enforces a maximum of 100 emails per day when sending is enabled.</p></details>
    <details><summary>Where does prospect information come from?</summary><p>Records can be added manually, imported from sources you are authorized to use, or discovered through configured public sources. Each discovered record retains provenance and remains review-only until contact permission is confirmed.</p></details>
    <details><summary>What do the AI agents actually do?</summary><p>Six specialized agents support market analysis, discovery, extraction, growth strategy, campaign copy and follow-up analysis. AI features depend on the deployed Workers AI binding and configured limits.</p></details>
    <details><summary>Do you guarantee customers or revenue?</summary><p>No. SCALEFLOW provides workflow and decision-support tools. Results depend on your market, offer, data quality and execution. No leads, sales or revenue are guaranteed.</p></details>
    <details><summary>How does the Founding 100 offer work?</summary><p>It is USD 149 paid once for 365 days of access, limited to the first 100 verified companies. There is no automatic renewal. Access is granted only after Polar verifies the payment through its webhook.</p></details>
    <details><summary>Can I control my data and team access?</summary><p>Yes. Workspace roles, invitations, audit history, data export and account controls are available. See the privacy policy and terms for details.</p></details>
  </div>
</div></section>

<section class="sf-final-cta"><div class="container"><p class="sf-kicker">YOUR NEXT GROWTH STEP STARTS HERE</p><h2>Bring your growth workflow into focus.</h2><p>Start with a workspace. Keep the process visible. Make every next step intentional.</p><div class="actions"><a class="btn sf-btn-primary" href="/signup">Create your SCALEFLOW account <span>→</span></a><a class="btn btn-secondary sf-btn-secondary" href="/pricing">View the offer</a></div></div></section>
`;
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
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="description" content="${description}">
<title>${title} — AI Business Growth Agent</title>
<link rel="stylesheet" href="/assets/site.css">
<script src="/assets/app.js" defer></script>
</head>
<body>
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
      <p class="muted small" style="margin-top:14px">By creating an account you agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>. Already registered? <a href="/login">Sign in</a>.</p>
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
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Growth Overview — ScaleFlow workspace</title>
<link rel="stylesheet" href="/assets/site.css">
<script src="/assets/app.js" defer></script>
</head>
<body data-page="app">
<a class="skip-link" href="#view">Skip to content</a>
<div class="app-shell" id="app">
  <aside class="sidebar" aria-label="Workspace navigation">
    <a class="sf-brand" href="#/overview" aria-label="ScaleFlow workspace home">SCALE<span>FLOW</span></a>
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
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Platform administration — AI Business Growth Agent</title>
<link rel="stylesheet" href="/assets/site.css">
<script src="/assets/admin.js" defer></script>
</head>
<body data-page="admin">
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
