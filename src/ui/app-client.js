export const APP_JS = String.raw`
(function () {
  "use strict";
  var page = document.body.getAttribute("data-page") || "";

  function byId(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function getCookie(name) {
    var parts = document.cookie ? document.cookie.split(";") : [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (p.indexOf(name + "=") === 0) return decodeURIComponent(p.slice(name.length + 1));
    }
    return "";
  }
  function csrfToken() { return getCookie("__Host-csrf"); }
  function showMessage(id, text, kind) {
    var el = byId(id);
    if (!el) return;
    if (!text) { el.innerHTML = ""; return; }
    var cls = kind === "error" ? "alert-danger" : kind === "ok" ? "alert-ok" : kind === "warn" ? "alert-warn" : "";
    el.innerHTML = '<div class="alert ' + cls + '" role="status">' + esc(text) + "</div>";
  }
  async function api(path, options) {
    options = options || {};
    var method = options.method || "GET";
    var headers = {};
    var init = { method: method, credentials: "same-origin", headers: headers };
    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    if (method !== "GET") headers["x-csrf-token"] = csrfToken();
    var response = await fetch(path, init);
    var data = null;
    try { data = await response.json(); } catch (e) { data = null; }
    if (!response.ok) {
      if (response.status === 401 && options.redirectOn401 !== false && path.indexOf("/api/auth/") !== 0) {
        window.location.href = "/login";
      }
      var err = new Error((data && data.error) || ("Request failed (" + response.status + ")"));
      err.status = response.status;
      err.data = data;
      throw err;
    }
    return data;
  }
  function fmtDate(value) {
    if (!value) return "";
    var d = new Date(value);
    return isNaN(d.getTime()) ? String(value) : d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  }
  function statusBadge(status) {
    var cls = "badge";
    if (status === "qualified" || status === "customer" || status === "approved" || status === "completed" || status === "active") cls += " badge-ok";
    else if (status === "review" || status === "new" || status === "in_progress" || status === "pending") cls += " badge-info";
    else if (status === "paused" || status === "suspended") cls += " badge-warn";
    else if (status === "suppressed" || status === "excluded" || status === "closed" || status === "revoked" || status === "expired") cls += " badge-danger";
    return '<span class="' + cls + '">' + esc(status) + "</span>";
  }
  function nextParam() {
    var next = new URLSearchParams(window.location.search).get("next");
    if (next && next.charAt(0) === "/" && next.charAt(1) !== "/") return next;
    return "/app";
  }
  function bindOptional(id, event, handler) {
    var el = byId(id);
    if (el) el.addEventListener(event, handler);
  }

  async function initLogin() {
    var form = byId("login-form");
    if (!form) return;
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var email = byId("login-email").value.trim();
      var password = byId("login-password").value;
      if (!email || !password) { showMessage("form-message", "Enter your email and password.", "error"); return; }
      try {
        await api("/api/auth/login", { method: "POST", body: { email: email, password: password }, redirectOn401: false });
        window.location.href = nextParam();
      } catch (err) { showMessage("form-message", err.message, "error"); }
    });
  }

  async function initSignup() {
    var form = byId("signup-form");
    if (!form) return;
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var email = byId("signup-email").value.trim();
      var password = byId("signup-password").value;
      var organizationName = byId("signup-org").value.trim();
      if (!email) { showMessage("form-message", "Enter a valid email address.", "error"); return; }
      if (password.length < 12) { showMessage("form-message", "Password must be at least 12 characters.", "error"); return; }
      try {
        await api("/api/auth/signup", { method: "POST", body: { email: email, password: password, organizationName: organizationName || undefined }, redirectOn401: false });
        window.location.href = nextParam();
      } catch (err) { showMessage("form-message", err.message, "error"); }
    });
  }

  async function initForgot() {
    var form = byId("forgot-form");
    if (!form) return;
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var email = byId("forgot-email").value.trim();
      try {
        var data = await api("/api/auth/password/forgot", { method: "POST", body: { email: email }, redirectOn401: false });
        if (data.delivery === "not_configured") {
          showMessage("form-message", "Password reset requires email delivery, which is not configured by the platform operator yet. No link was sent.", "warn");
        } else {
          showMessage("form-message", data.message || "Check your email for a reset link.", "ok");
        }
      } catch (err) { showMessage("form-message", err.message, "error"); }
    });
  }

  async function initReset() {
    var form = byId("reset-form");
    if (!form) return;
    var token = new URLSearchParams(window.location.search).get("token") || "";
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var password = byId("reset-password").value;
      if (password.length < 12) { showMessage("form-message", "Password must be at least 12 characters.", "error"); return; }
      try {
        await api("/api/auth/password/reset", { method: "POST", body: { token: token, password: password }, redirectOn401: false });
        showMessage("form-message", "Password updated. You can now sign in with your new password.", "ok");
        form.classList.add("hidden");
      } catch (err) { showMessage("form-message", err.message, "error"); }
    });
  }

  async function initVerify() {
    var form = byId("verify-form");
    if (!form) return;
    var token = new URLSearchParams(window.location.search).get("token") || "";
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      try {
        await api("/api/auth/email/verify/confirm", { method: "POST", body: { token: token }, redirectOn401: false });
        showMessage("form-message", "Email verified. You can return to your workspace.", "ok");
        form.classList.add("hidden");
      } catch (err) { showMessage("form-message", err.message, "error"); }
    });
  }

  async function initInvite() {
    if (!byId("invite-preview")) return;
    var token = new URLSearchParams(window.location.search).get("token") || "";
    var preview = byId("invite-preview");
    var actions = byId("invite-actions");
    if (!token) { preview.textContent = "This invitation link is missing its token."; return; }
    try {
      var data = await api("/api/invitations/preview?token=" + encodeURIComponent(token), { redirectOn401: false });
      if (!data.valid) { preview.textContent = "This invitation is invalid, expired, or already used."; return; }
      preview.innerHTML = "<p>You have been invited to join <strong>" + esc(data.organizationName) + "</strong> as <strong>" + esc(data.role) + "</strong>.</p><p class=\"muted small\">Invitation for " + esc(data.email) + "</p>";
      var session = null;
      try { session = await api("/api/auth/session", { redirectOn401: false }); } catch (e) { session = null; }
      if (session && session.authenticated) {
        if (session.user.email.toLowerCase() !== String(data.email).toLowerCase()) {
          actions.innerHTML = '<div class="alert alert-warn">You are signed in as ' + esc(session.user.email) + ". This invitation is for " + esc(data.email) + ". Sign out and sign in with the invited email address.</div>";
          return;
        }
        actions.innerHTML = '<button class="btn" id="accept-invite" type="button">Accept invitation</button>';
        byId("accept-invite").addEventListener("click", async function () {
          try {
            await api("/api/invitations/accept", { method: "POST", body: { token: token } });
            window.location.href = "/app";
          } catch (err) { showMessage("form-message", err.message, "error"); }
        });
      } else {
        var here = encodeURIComponent("/invite?token=" + token);
        actions.innerHTML = '<a class="btn" href="/login?next=' + here + '">Sign in to accept</a><a class="btn btn-secondary" href="/signup?next=' + here + '">Create an account</a><p class="muted small">Use the email address this invitation was sent to.</p>';
      }
    } catch (err) { preview.textContent = err.message || "Could not load invitation."; }
  }

  var state = { me: null };

  function setBanner(html) { byId("global-banner").innerHTML = html || ""; }

  function updateNav(section) {
    var links = document.querySelectorAll(".sidebar a");
    for (var i = 0; i < links.length; i++) {
      links[i].classList.toggle("active", links[i].getAttribute("data-route") === section);
    }
  }

  async function initApp() {
    if (page !== "app") return;
    try {
      state.me = await api("/api/me");
    } catch (err) {
      if (err.status !== 401) setBanner('<div class="banner-strip">' + esc(err.message) + "</div>");
      return;
    }
    byId("org-badge").textContent = state.me.organization.name;
    byId("who").innerHTML = esc(state.me.user.email) + "<br>" + esc(state.me.organization.name) + " &middot; " + esc(state.me.role) + (state.me.user.emailVerified ? "" : " &middot; email not verified");
    if (state.me.automationPaused) {
      setBanner('<div class="banner-strip">Automation is paused' + (state.me.platform.outreachPaused ? " by the platform administrator" : " for this workspace") + ". Campaign drafts, approvals, and follow-ups are blocked until it resumes.</div>");
    }
    var logout = byId("logout-btn");
    if (logout) logout.addEventListener("click", async function () {
      try { await api("/api/auth/logout", { method: "POST", body: {} }); } catch (e) {}
      window.location.href = "/";
    });
    window.addEventListener("hashchange", renderRoute);
    renderRoute();
  }

  function renderRoute() {
    var hash = window.location.hash || "#/overview";
    var parts = hash.replace(/^#\/?/, "").split("/");
    var section = parts[0] || "overview";
    var id = parts[1] ? decodeURIComponent(parts[1]) : null;
    updateNav(section === "prospects" ? "prospects" : section === "campaigns" ? "campaigns" : section);
    var view = byId("view");
    view.innerHTML = '<p class="muted">Loading…</p>';
    var handler = views[section] || views.overview;
    handler(view, id).catch(function (err) {
      view.innerHTML = '<div class="alert alert-danger">' + esc(err.message || "Could not load this view.") + "</div>";
    });
  }

  function on(root, selector, event, handler) {
    var nodes = root.querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) nodes[i].addEventListener(event, handler);
  }

  var views = {};

  views.overview = async function (view) {
    var data = await api("/api/overview");
    var m = data.metrics;
    var u = data.usage;
    var recs = data.recommendations.length
      ? '<ul class="list">' + data.recommendations.map(function (r) { return '<li><span class="badge badge-warn">' + esc(r.priority) + "</span> <strong>" + esc(r.subject) + "</strong><br>" + esc(r.reason) + "<br><span class=\"muted small\">" + esc(r.suggestedAction) + "</span></li>"; }).join("") + "</ul>"
      : '<p class="muted">No recommendations right now. Add prospects and follow-up tasks to get suggestions.</p>';
    var activity = data.recentActivity.length
      ? '<ul class="timeline">' + data.recentActivity.map(function (a) { return "<li><strong>" + esc(a.type) + "</strong> &middot; " + esc(a.detail) + "<br><span class=\"muted small\">" + esc(fmtDate(a.createdAt)) + "</span></li>"; }).join("") + "</ul>"
      : '<p class="muted">No activity yet. Add your first prospect to get started.</p>';
    view.innerHTML =
      '<div class="page-head"><div><h1>Overview</h1><p>' + esc(state.me.organization.name) + " &middot; " + esc(data.note) + "</p></div>" +
      '<div class="row"><a class="btn" href="#/prospects">Add prospects</a><a class="btn btn-secondary" href="#/campaigns">New campaign draft</a></div></div>' +
      (data.automationPaused ? '<div class="alert alert-warn">Automation is paused. Campaign actions and follow-ups are blocked.</div>' : "") +
      '<div class="metric-grid">' +
      '<div class="metric"><small>Prospects total</small><strong>' + m.prospectsTotal + '</strong></div>' +
      '<div class="metric"><small>Added last 30 days</small><strong>' + m.prospectsAdded30d + '</strong></div>' +
      '<div class="metric"><small>Needs review</small><strong>' + m.prospectsNeedsReview + '</strong></div>' +
      '<div class="metric"><small>Drafts awaiting approval</small><strong>' + m.draftsAwaitingApproval + '</strong></div>' +
      '<div class="metric"><small>Replies received</small><strong>' + m.repliesReceived + '</strong></div>' +
      '<div class="metric"><small>Follow-ups due</small><strong>' + m.tasksDue + '</strong></div>' +
      '<div class="metric"><small>Suppressed contacts</small><strong>' + m.prospectsSuppressed + '</strong></div>' +
      '<div class="metric"><small>Open tasks</small><strong>' + m.tasksOpen + '</strong></div>' +
      "</div>" +
      '<div class="grid grid-2">' +
      '<section class="panel"><h3>Plan usage &middot; ' + esc(u.plan) + ' (month ' + esc(u.month) + ')</h3><ul class="list">' +
      '<li>Prospects: <strong>' + u.used.prospects + "</strong> / " + u.limits.prospects + "</li>" +
      '<li>Campaign drafts: <strong>' + u.used.campaignDrafts + "</strong> / " + u.limits.campaignDrafts + "</li>" +
      '<li>Reports: <strong>' + u.used.reports + "</strong> / " + u.limits.reports + "</li></ul>" +
      '<p class="muted small">Billing is not configured. Plan limits are trial defaults.</p><p><a href="#/billing">Usage &amp; billing</a></p></section>' +
      '<section class="panel"><h3>Recommendations for human review</h3>' + recs + "</section>" +
      "</div><section class=\"panel\" style=\"margin-top:16px\"><h3>Recent activity</h3>" + activity + "</section>";
  };

  views.prospects = async function (view, id) {
    if (id) return renderProspectDetail(view, id);
    var q = state.q || "";
    var status = state.status || "";
    var pageNum = state.page || 1;
    var data = await api("/api/leads?q=" + encodeURIComponent(q) + "&status=" + encodeURIComponent(status) + "&limit=25&page=" + pageNum);
    var rows = data.prospects.length
      ? '<div class="table-wrap"><table><thead><tr><th>Company / contact</th><th>Source &amp; collected</th><th>Status</th><th>Score</th><th>Permission</th><th></th></tr></thead><tbody>' +
        data.prospects.map(function (p) {
          return "<tr><td><strong>" + esc(p.company) + "</strong>" + (p.contactName ? "<br>" + esc(p.contactName) : "") + (p.email ? '<br><span class="muted small">' + esc(p.email) + "</span>" : "") + "</td>" +
            "<td>" + esc(p.source) + '<br><span class="muted small">' + esc(fmtDate(p.collectedAt)) + "</span></td>" +
            "<td>" + statusBadge(p.status) + (p.suppressed ? ' <span class="badge badge-danger">suppressed</span>' : "") + "</td>" +
            "<td>" + (p.score === null ? '<span class="muted">Not scored</span>' : "<strong>" + p.score + "</strong> " + esc(p.scoreFactors && p.scoreFactors.band ? p.scoreFactors.band : "")) + "</td>" +
            "<td>" + (p.contactPermitted ? '<span class="badge badge-ok">permitted</span>' : '<span class="badge badge-warn">not permitted</span>') + "</td>" +
            '<td><a class="btn btn-secondary btn-small" href="#/prospects/' + encodeURIComponent(p.id) + '">Open</a></td></tr>';
        }).join("") + "</tbody></table></div>"
      : '<div class="empty"><p>No prospects yet.</p><p>Add a prospect manually or import a JSON list from a lawful source. Every record keeps its source, source URL, collection time, lawful basis, and permission status.</p></div>';
    var pages = Math.max(1, Math.ceil(data.total / data.limit));
    view.innerHTML =
      '<div class="page-head"><div><h1>Prospects</h1><p>' + data.total + " prospects in this workspace. Research is separate from outreach authorization.</p></div>" +
      '<div class="row"><a class="btn btn-secondary" href="/api/leads/export" download>Export CSV</a></div></div>' +
      '<div id="prospect-msg"></div>' +
      '<form id="prospect-search" class="inline-form" style="margin-bottom:14px">' +
      '<div class="field"><label for="p-q">Search</label><input id="p-q" type="search" placeholder="Company, email, contact, industry, website" value="' + esc(q) + '"></div>' +
      '<div class="field" style="max-width:190px"><label for="p-status">Status</label><select id="p-status"><option value="">All statuses</option>' +
      ["new", "qualified", "in_conversation", "customer", "closed", "suppressed"].map(function (s) { return '<option value="' + s + '"' + (status === s ? " selected" : "") + ">" + s + "</option>"; }).join("") +
      '</select></div><button class="btn" type="submit">Filter</button></form>' +
      '<details style="margin-bottom:12px"><summary>Add a prospect manually</summary>' +
      '<form id="add-prospect" class="form-grid" style="margin-top:12px">' +
      '<div class="grid grid-2"><div class="field"><label for="a-company">Company *</label><input id="a-company" required maxlength="200"></div>' +
      '<div class="field"><label for="a-contact">Contact name</label><input id="a-contact" maxlength="120"></div>' +
      '<div class="field"><label for="a-email">Email</label><input id="a-email" type="email" maxlength="254"></div>' +
      '<div class="field"><label for="a-website">Website</label><input id="a-website" type="url" placeholder="https://"></div>' +
      '<div class="field"><label for="a-industry">Industry</label><input id="a-industry" maxlength="120"></div>' +
      '<div class="field"><label for="a-country">Country</label><input id="a-country" maxlength="120"></div></div>' +
      '<div class="field"><label for="a-need">Observed need summary (verified facts only)</label><textarea id="a-need" maxlength="1000"></textarea></div>' +
      '<div class="grid grid-2"><div class="field"><label for="a-source">Source *</label><input id="a-source" required maxlength="200" placeholder="Company website / user-provided CRM record"></div>' +
      '<div class="field"><label for="a-source-url">Source URL *</label><input id="a-source-url" type="url" required placeholder="https://"></div>' +
      '<div class="field"><label for="a-basis">Lawful basis *</label><input id="a-basis" required maxlength="300" placeholder="Legitimate interest / consent / contract"></div>' +
      '<div class="field"><label for="a-permitted">Contact permission</label><select id="a-permitted"><option value="false">Not permitted</option><option value="true">Explicitly permitted</option></select></div></div>' +
      '<label class="check"><input type="checkbox" id="a-consent"> I confirm this record comes from a lawful source and the permission status is accurate.</label>' +
      '<div><button class="btn" type="submit">Add prospect</button></div></form></details>' +
      '<details style="margin-bottom:16px"><summary>Import prospects from JSON</summary>' +
      '<form id="import-prospects" class="form-grid" style="margin-top:12px">' +
      '<div class="field"><label for="i-basis">Lawful basis for this import *</label><input id="i-basis" required maxlength="300" placeholder="Legitimate interest / consent / contract"></div>' +
      '<div class="field"><label for="i-records">Records (JSON array, max 500)</label><textarea id="i-records" style="min-height:150px" placeholder=\'[{"company":"Acme Co","contactEmail":"sales@acme.com","source":"Company website","sourceUrl":"https://acme.com/contact","contactPermitted":false}]\'></textarea><span class="hint">Each record needs company, contactEmail, source, sourceUrl, and an explicit boolean contactPermitted. Duplicates and suppressed contacts are skipped.</span></div>' +
      '<div><button class="btn" type="submit">Import</button></div></form></details>' +
      rows +
      '<div class="row" style="margin-top:12px"><button class="btn btn-secondary btn-small" id="prev-page"' + (pageNum <= 1 ? " disabled" : "") + '>Previous</button><span class="muted">Page ' + pageNum + " of " + pages + '</span><button class="btn btn-secondary btn-small" id="next-page"' + (pageNum >= pages ? " disabled" : "") + '>Next</button></div>';

    byId("prospect-search").addEventListener("submit", function (ev) {
      ev.preventDefault(); state.q = byId("p-q").value.trim(); state.status = byId("p-status").value; state.page = 1; renderRoute();
    });
    bindOptional("prev-page", "click", function () { if (pageNum > 1) { state.page = pageNum - 1; renderRoute(); } });
    bindOptional("next-page", "click", function () { if (pageNum < pages) { state.page = pageNum + 1; renderRoute(); } });
    byId("add-prospect").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      if (!byId("a-consent").checked) { showMessage("prospect-msg", "Confirm the lawful source and permission status before adding.", "error"); return; }
      try {
        await api("/api/leads", { method: "POST", body: {
          company: byId("a-company").value, contactName: byId("a-contact").value, email: byId("a-email").value,
          website: byId("a-website").value, industry: byId("a-industry").value, country: byId("a-country").value,
          needSummary: byId("a-need").value, source: byId("a-source").value, sourceUrl: byId("a-source-url").value,
          lawfulBasis: byId("a-basis").value, contactPermitted: byId("a-permitted").value === "true"
        } });
        state.q = ""; state.status = ""; state.page = 1; renderRoute();
      } catch (err) { showMessage("prospect-msg", err.message, "error"); }
    });
    byId("import-prospects").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var records;
      try { records = JSON.parse(byId("i-records").value); } catch (e) { showMessage("prospect-msg", "Records must be valid JSON.", "error"); return; }
      try {
        var result = await api("/api/leads/import", { method: "POST", body: { lawfulBasis: byId("i-basis").value, records: records } });
        renderRoute();
        showMessage("prospect-msg", "Imported " + result.imported + " of " + result.total + ". Skipped duplicates: " + result.skippedDuplicates + ". Skipped suppressed: " + result.skippedSuppressed + ".", "ok");
      } catch (err) { showMessage("prospect-msg", err.message, "error"); }
    });
  };

  async function renderProspectDetail(view, id) {
    var data = await api("/api/leads/" + encodeURIComponent(id));
    var p = data.prospect;
    var statusOptions = ["new", "qualified", "in_conversation", "customer", "closed"].map(function (s) { return '<option value="' + s + '"' + (p.status === s ? " selected" : "") + ">" + s + "</option>"; }).join("");
    var score = p.score === null ? '<p class="muted">Not scored yet. Score from explicit evidence signals below.</p>' :
      "<p><strong>Score: " + p.score + " / 100</strong> &middot; " + esc(p.scoreFactors && p.scoreFactors.band) + "</p>" +
      (p.scoreFactors && p.scoreFactors.factors ? '<ul class="list">' + p.scoreFactors.factors.map(function (f) { return "<li>" + (f.satisfied ? "&#10003;" : "&#10007;") + " " + esc(f.label) + " (" + f.points + "/" + f.maximum + ")</li>"; }).join("") + "</ul>" : "") +
      (p.scoreFactors && p.scoreFactors.nextStep ? '<p class="muted small">' + esc(p.scoreFactors.nextStep) + "</p>" : "");
    var signals = [["verifiedBusinessIdentity", "Business identity verified (20)"], ["relevantNeedSignal", "Relevant business need identified (25)"], ["decisionMakerIdentified", "Decision-maker identified (15)"], ["permittedContactChannel", "Contact channel and use permitted (25)"], ["recentIntentSignal", "Recent intent signal observed (15)"]];
    var signature = signals.map(function (s) { return '<label class="check"><input type="checkbox" data-signal="' + s[0] + '"' + (p.scoreFactors && p.scoreFactors.factors && p.scoreFactors.factors.some(function (f) { return f.key === s[0] && f.satisfied; }) ? " checked" : "") + "> " + esc(s[1]) + "</label>"; }).join("");
    var notes = data.notes.length ? '<ul class="list">' + data.notes.map(function (n) { return "<li>" + esc(n.note) + '<br><span class="muted small">' + esc(fmtDate(n.createdAt)) + "</span></li>"; }).join("") + "</ul>" : '<p class="muted">No notes yet.</p>';
    var tasks = data.tasks.length ? '<ul class="list">' + data.tasks.map(function (t) { return "<li><strong>" + esc(t.title) + "</strong> " + statusBadge(t.status) + '<br><span class="muted small">Due ' + esc(fmtDate(t.dueAt)) + " &middot; " + esc(t.priority) + "</span></li>"; }).join("") + "</ul>" : '<p class="muted">No follow-up tasks for this prospect.</p>';
    var messages = data.campaignMessages.length ? '<ul class="list">' + data.campaignMessages.map(function (m) { return "<li><strong>" + esc(m.campaignName) + "</strong> " + statusBadge(m.status) + '<br><span class="muted small">' + esc(m.subject) + (m.exclusionReason ? " &middot; " + esc(m.exclusionReason) : "") + "</span></li>"; }).join("") + "</ul>" : '<p class="muted">No campaign drafts for this prospect.</p>';
    var timeline = data.activities.length ? '<ul class="timeline">' + data.activities.map(function (a) { return "<li><strong>" + esc(a.type) + "</strong> &middot; " + esc(a.detail) + '<br><span class="muted small">' + esc(fmtDate(a.createdAt)) + "</span></li>"; }).join("") + "</ul>" : '<p class="muted">No activity yet.</p>';

    view.innerHTML =
      '<div class="page-head"><div><p><a href="#/prospects">&larr; Back to prospects</a></p><h1>' + esc(p.company) + "</h1><p>" + statusBadge(p.status) + (p.suppressed ? ' <span class="badge badge-danger">suppressed</span>' : "") + "</p></div></div>" +
      '<div id="detail-msg"></div>' +
      (p.suppressed ? '<div class="alert alert-danger">This contact is suppressed. Drafts and follow-ups exclude this contact and it cannot be re-imported for outreach.' + (data.suppression ? " Reason: " + esc(data.suppression.reason) + "." : "") + "</div>" : "") +
      '<div class="grid grid-2">' +
      '<section class="panel"><h3>Company profile &amp; provenance</h3><ul class="list">' +
      "<li>Contact: " + esc(p.contactName || "—") + "</li><li>Email: " + esc(p.email || "—") + "</li><li>Website: " + (p.website ? esc(p.website) : "—") + "</li>" +
      "<li>Industry: " + esc(p.industry || "—") + " &middot; Country: " + esc(p.country || "—") + "</li>" +
      "<li>Source: " + esc(p.source) + '<br><span class="muted small">' + esc(p.sourceUrl) + "</span></li>" +
      "<li>Collected: " + esc(fmtDate(p.collectedAt)) + "</li><li>Lawful basis: " + esc(p.lawfulBasis) + "</li>" +
      "<li>Contact permission: " + (p.contactPermitted ? '<span class="badge badge-ok">permitted</span>' : '<span class="badge badge-warn">not permitted</span>') + "</li></ul>" +
      (p.suppressed ? "" :
      '<form id="update-prospect" class="form-grid" style="margin-top:14px">' +
      '<div class="grid grid-2"><div class="field"><label for="u-status">Status</label><select id="u-status">' + statusOptions + "</select></div>" +
      '<div class="field"><label for="u-permitted">Contact permission</label><select id="u-permitted"><option value="false"' + (p.contactPermitted ? "" : " selected") + '>Not permitted</option><option value="true"' + (p.contactPermitted ? " selected" : "") + '>Explicitly permitted</option></select></div></div>' +
      '<div class="field"><label for="u-email">Email</label><input id="u-email" type="email" value="' + esc(p.email || "") + '"></div>' +
      '<div class="field"><label for="u-need">Observed need summary</label><textarea id="u-need" maxlength="1000">' + esc(p.needSummary || "") + "</textarea></div>" +
      '<div class="row"><button class="btn" type="submit">Save changes</button></div></form>' +
      '<div class="row" style="margin-top:12px"><input id="suppress-reason" placeholder="Suppression reason (optional)" maxlength="300" style="flex:1;min-width:160px;padding:8px 10px;border-radius:8px;border:1px solid #35415f;background:#0b1328;color:var(--text)"><button class="btn btn-danger btn-small" id="suppress-btn" type="button">Suppress contact</button><button class="btn btn-secondary btn-small" id="delete-btn" type="button">Delete prospect</button></div>') +
      "</section>" +
      '<section class="panel"><h3>Fit score (transparent rules)</h3>' + score +
      '<form id="score-form" class="form-grid" style="margin-top:12px">' + signature + '<div><button class="btn btn-secondary" type="submit">Recalculate score</button></div></form>' +
      '<p class="muted small">Scores prioritize human review only. They never authorize outreach.</p></section>' +
      "</div>" +
      '<div class="grid grid-2" style="margin-top:16px">' +
      '<section class="panel"><h3>Notes</h3>' + notes + '<form id="note-form" class="form-grid" style="margin-top:12px"><div class="field"><label for="note-text">Add note</label><textarea id="note-text" maxlength="5000"></textarea></div><div><button class="btn btn-secondary" type="submit">Add note</button></div></form></section>' +
      '<section class="panel"><h3>Tasks</h3>' + tasks + '<h3 style="margin-top:14px">Campaign drafts</h3>' + messages + "</section>" +
      "</div>" +
      '<section class="panel" style="margin-top:16px"><h3>Activity timeline</h3>' + timeline + "</section>";

    bindOptional("update-prospect", "submit", async function (ev) {
      ev.preventDefault();
      try {
        await api("/api/leads/" + encodeURIComponent(id), { method: "PATCH", body: {
          status: byId("u-status").value, contactPermitted: byId("u-permitted").value === "true",
          email: byId("u-email").value, needSummary: byId("u-need").value
        } });
        renderRoute();
      } catch (err) { showMessage("detail-msg", err.message, "error"); }
    });
    bindOptional("score-form", "submit", async function (ev) {
      ev.preventDefault();
      var inputs = byId("score-form").querySelectorAll("[data-signal]");
      var signalsObj = {};
      for (var i = 0; i < inputs.length; i++) signalsObj[inputs[i].getAttribute("data-signal")] = inputs[i].checked;
      try { await api("/api/leads/" + encodeURIComponent(id) + "/score", { method: "POST", body: { signals: signalsObj } }); renderRoute(); }
      catch (err) { showMessage("detail-msg", err.message, "error"); }
    });
    bindOptional("suppress-btn", "click", async function () {
      if (!window.confirm("Suppress this contact? Drafts and follow-ups will exclude it immediately.")) return;
      try { await api("/api/leads/" + encodeURIComponent(id) + "/suppress", { method: "POST", body: { reason: byId("suppress-reason").value } }); renderRoute(); }
      catch (err) { showMessage("detail-msg", err.message, "error"); }
    });
    bindOptional("delete-btn", "click", async function () {
      if (!window.confirm("Delete this prospect and its notes, activities, tasks, and drafts?")) return;
      try { await api("/api/leads/" + encodeURIComponent(id), { method: "DELETE" }); window.location.hash = "#/prospects"; }
      catch (err) { showMessage("detail-msg", err.message, "error"); }
    });
    bindOptional("note-form", "submit", async function (ev) {
      ev.preventDefault();
      try { await api("/api/leads/" + encodeURIComponent(id) + "/notes", { method: "POST", body: { note: byId("note-text").value } }); renderRoute(); }
      catch (err) { showMessage("detail-msg", err.message, "error"); }
    });
  }

  views.campaigns = async function (view, id) {
    if (id) return renderCampaignDetail(view, id);
    var [data, leadsData] = await Promise.all([api("/api/campaigns"), api("/api/leads?limit=100")]);
    var rows = data.campaigns.length
      ? '<div class="table-wrap"><table><thead><tr><th>Campaign</th><th>Status</th><th>Drafts</th><th>Approved</th><th>Excluded</th><th>Created</th><th></th></tr></thead><tbody>' +
        data.campaigns.map(function (c) {
          return "<tr><td><strong>" + esc(c.name) + "</strong>" + (c.audience ? '<br><span class="muted small">' + esc(c.audience) + "</span>" : "") + "</td><td>" + statusBadge(c.status) + "</td><td>" + c.draftCount + "</td><td>" + c.approvedCount + "</td><td>" + c.excludedCount + "</td><td>" + esc(fmtDate(c.createdAt)) + '</td><td><a class="btn btn-secondary btn-small" href="#/campaigns/' + encodeURIComponent(c.id) + '">Open</a></td></tr>';
        }).join("") + "</tbody></table></div>"
      : '<div class="empty"><p>No campaigns yet.</p><p>Create a draft campaign from permitted prospects with an observed need. Drafts are never sent automatically.</p></div>';
    var leadOptions = leadsData.prospects.map(function (p) {
      var flags = [];
      if (p.status === "suppressed" || p.suppressed) flags.push("suppressed");
      if (!p.contactPermitted) flags.push("not permitted");
      if (!p.needSummary) flags.push("no observed need");
      return '<label class="check"><input type="checkbox" data-lead="' + esc(p.id) + '"> ' + esc(p.company) + (p.email ? " &middot; " + esc(p.email) : "") + (flags.length ? ' <span class="badge badge-warn">' + esc(flags.join(", ")) + "</span>" : ' <span class="badge badge-ok">eligible</span>') + "</label>";
    }).join("");
    view.innerHTML =
      '<div class="page-head"><div><h1>Campaigns</h1><p>Draft-only outreach workspace. Sending is disabled and nothing is sent automatically.</p></div></div>' +
      '<div id="campaign-msg"></div>' +
      '<details style="margin-bottom:16px"><summary>Create a draft campaign</summary>' +
      '<form id="campaign-form" class="form-grid" style="margin-top:12px">' +
      '<div class="grid grid-2"><div class="field"><label for="c-name">Campaign name *</label><input id="c-name" required maxlength="160"></div>' +
      '<div class="field"><label for="c-audience">Audience label</label><input id="c-audience" maxlength="200" placeholder="Professional services"></div></div>' +
      '<div class="field"><label for="c-cta">Call to action *</label><input id="c-cta" required maxlength="240" value="Would a short 15-minute conversation be useful? Reply to let me know."></div>' +
      '<div class="field"><label>Select prospects (permitted contacts with an observed need are eligible)</label><div style="display:grid;gap:6px;max-height:260px;overflow:auto;padding:8px;border:1px solid var(--line);border-radius:9px">' + (leadOptions || '<span class="muted">No prospects yet. Add prospects first.</span>') + "</div></div>" +
      '<p class="muted small">Drafts use your workspace value proposition from Workspace settings. Add one there before generating.</p>' +
      '<div><button class="btn" type="submit">Generate drafts</button></div></form></details>' + rows;
    bindOptional("campaign-form", "submit", async function (ev) {
      ev.preventDefault();
      var checked = byId("campaign-form").querySelectorAll("[data-lead]:checked");
      var ids = [];
      for (var i = 0; i < checked.length; i++) ids.push(checked[i].getAttribute("data-lead"));
      if (!ids.length) { showMessage("campaign-msg", "Select at least one prospect.", "error"); return; }
      try {
        var result = await api("/api/campaigns", { method: "POST", body: { name: byId("c-name").value, audience: byId("c-audience").value, callToAction: byId("c-cta").value, leadIds: ids } });
        state.lastExcluded = result.excluded || [];
        window.location.hash = "#/campaigns/" + encodeURIComponent(result.campaign.id);
      } catch (err) { showMessage("campaign-msg", err.message, "error"); }
    });
  };

  async function renderCampaignDetail(view, id) {
    var data = await api("/api/campaigns/" + encodeURIComponent(id));
    var c = data.campaign;
    var role = state.me.role;
    var canApprove = (role === "owner" || role === "admin");
    var actions = "";
    if (c.status === "draft") actions = '<button class="btn" id="submit-campaign" type="button">Submit for review</button>';
    if (c.status === "review") {
      actions = canApprove
        ? '<label class="check"><input type="checkbox" id="approve-confirm"> I reviewed the recipients, message content, and permission status.</label><button class="btn" id="approve-campaign" type="button">Approve campaign</button>'
        : '<span class="muted">Waiting for an owner or admin to approve.</span>';
      actions += '<button class="btn btn-secondary" id="pause-campaign" type="button">Pause</button>';
    }
    if (c.status === "approved") actions = '<button class="btn btn-secondary" id="pause-campaign" type="button">Pause</button>';
    if (c.status === "paused") actions = '<button class="btn" id="resume-campaign" type="button">Resume for review</button>';
    var rows = data.messages.length
      ? '<div class="table-wrap"><table><thead><tr><th>Recipient</th><th>Subject &amp; body</th><th>Status</th></tr></thead><tbody>' +
        data.messages.map(function (m) {
          return "<tr><td><strong>" + esc(m.company || "") + "</strong><br>" + esc(m.recipientEmail) + "</td><td><strong>" + esc(m.subject) + '</strong><details style="margin-top:6px;padding:8px 10px"><summary>View draft body</summary><div class="code-box">' + esc(m.body) + "</div></details></td><td>" + statusBadge(m.status) + (m.exclusionReason ? '<br><span class="muted small">' + esc(m.exclusionReason) + "</span>" : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<div class="empty">No messages in this campaign.</div>';
    view.innerHTML =
      '<div class="page-head"><div><p><a href="#/campaigns">&larr; Back to campaigns</a></p><h1>' + esc(c.name) + "</h1><p>" + statusBadge(c.status) + (c.approvedAt ? ' <span class="muted small">Approved ' + esc(fmtDate(c.approvedAt)) + "</span>" : "") + "</p></div></div>" +
      '<div id="campaign-detail-msg"></div>' +
      '<div class="alert alert-warn"><strong>Sending is disabled.</strong> Approved campaigns remain unsent drafts. No email provider is configured for outreach.</div>' +
      '<section class="panel" style="margin-bottom:16px"><h3>Campaign details</h3><ul class="list"><li>Audience: ' + esc(c.audience || "—") + "</li><li>Value proposition: " + esc(c.valueProposition) + "</li><li>Call to action: " + esc(c.callToAction) + "</li><li>Created: " + esc(fmtDate(c.createdAt)) + "</li></ul>" +
      '<div class="row" style="margin-top:12px">' + actions + "</div></section>" +
      "<h3>Recipients &amp; drafts</h3>" + rows +
      '<p class="muted small" style="margin-top:12px">' + esc(data.note) + "</p>";
    bindOptional("submit-campaign", "click", async function () {
      try { await api("/api/campaigns/" + encodeURIComponent(id) + "/submit", { method: "POST", body: {} }); renderRoute(); }
      catch (err) { showMessage("campaign-detail-msg", err.message, "error"); }
    });
    bindOptional("approve-campaign", "click", async function () {
      if (!byId("approve-confirm").checked) { showMessage("campaign-detail-msg", "Tick the review confirmation before approving.", "error"); return; }
      try { await api("/api/campaigns/" + encodeURIComponent(id) + "/approve", { method: "POST", body: { confirm: true } }); renderRoute(); showMessage("campaign-detail-msg", "Campaign approved. Sending is disabled, so no messages were sent.", "ok"); }
      catch (err) { renderRoute(); showMessage("campaign-detail-msg", err.message, "error"); }
    });
    bindOptional("pause-campaign", "click", async function () {
      try { await api("/api/campaigns/" + encodeURIComponent(id) + "/pause", { method: "POST", body: {} }); renderRoute(); }
      catch (err) { showMessage("campaign-detail-msg", err.message, "error"); }
    });
    bindOptional("resume-campaign", "click", async function () {
      try { await api("/api/campaigns/" + encodeURIComponent(id) + "/resume", { method: "POST", body: {} }); renderRoute(); }
      catch (err) { showMessage("campaign-detail-msg", err.message, "error"); }
    });
  }

  views.inbox = async function (view) {
    var [data, leadsData] = await Promise.all([api("/api/inbox"), api("/api/leads?limit=100")]);
    var replies = data.replies.length
      ? '<ul class="list">' + data.replies.map(function (r) {
          var c = r.classification || {};
          return '<li><div class="row-between"><strong>' + esc(r.company || "Unknown prospect") + "</strong>" + '<span class="badge ' + (c.suppressContact ? "badge-danger" : c.intent === "interested" ? "badge-ok" : "badge-info") + '">' + esc(c.intent || "unclassified") + "</span></div>" +
            "<p style=\"margin:8px 0\">" + esc(r.text) + "</p><p class=\"muted small\" style=\"margin:0\">" + esc(c.recommendedAction || "") + " &middot; " + esc(fmtDate(r.createdAt)) + "</p></li>";
        }).join("") + "</ul>"
      : '<div class="empty">No replies logged yet. When a prospect replies, log it here so the contact can be classified and opted-out contacts suppressed immediately.</div>';
    var options = leadsData.prospects.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.company) + (p.email ? " (" + esc(p.email) + ")" : "") + "</option>"; }).join("");
    view.innerHTML =
      '<div class="page-head"><div><h1>Inbox</h1><p>No mailbox is connected. Log replies manually; opt-outs are suppressed immediately.</p></div></div>' +
      '<div id="inbox-msg"></div>' +
      '<section class="panel" style="margin-bottom:16px"><h3>Log a reply</h3><form id="reply-form" class="form-grid">' +
      '<div class="field"><label for="r-lead">Prospect</label><select id="r-lead">' + (options || '<option value="">No prospects yet</option>') + "</select></div>" +
      '<div class="field"><label for="r-text">Reply text</label><textarea id="r-text" required maxlength="10000"></textarea></div>' +
      '<div><button class="btn" type="submit">Classify reply</button></div></form></section>' +
      "<h3>Replies</h3>" + replies;
    bindOptional("reply-form", "submit", async function (ev) {
      ev.preventDefault();
      var leadId = byId("r-lead").value;
      if (!leadId) { showMessage("inbox-msg", "Add a prospect first.", "error"); return; }
      try {
        var result = await api("/api/inbox/replies", { method: "POST", body: { leadId: leadId, text: byId("r-text").value } });
        renderRoute();
        showMessage("inbox-msg", result.message, result.suppressed ? "warn" : "ok");
      } catch (err) { showMessage("inbox-msg", err.message, "error"); }
    });
  };

  views.tasks = async function (view) {
    var [followData, tasksData, leadsData] = await Promise.all([api("/api/follow-ups"), api("/api/tasks"), api("/api/leads?limit=100")]);
    var queue = followData.followUps.length
      ? '<div class="table-wrap"><table><thead><tr><th>Follow-up</th><th>Due</th><th>Next action</th><th>Status</th><th></th></tr></thead><tbody>' +
        followData.followUps.map(function (f) {
          var actions = "";
          if (f.status === "open" || f.status === "in_progress") actions += '<button class="btn btn-secondary btn-small" data-task="' + esc(f.id) + '" data-action="paused" type="button">Pause</button><button class="btn btn-secondary btn-small" data-task="' + esc(f.id) + '" data-action="completed" type="button">Complete</button>';
          if (f.status === "paused") actions += '<button class="btn btn-secondary btn-small" data-task="' + esc(f.id) + '" data-action="open" type="button">Resume</button>';
          return "<tr><td><strong>" + esc(f.title) + "</strong>" + (f.prospectCompany ? '<br><span class="muted small">' + esc(f.prospectCompany) + "</span>" : "") + "</td><td>" + esc(fmtDate(f.dueAt)) + (f.overdue ? ' <span class="badge badge-danger">overdue</span>' : "") + "</td><td>" + esc(f.nextAction) + (f.blockReasons && f.blockReasons.length ? '<br><span class="muted small">' + esc(f.blockReasons.join("; ")) + "</span>" : "") + "</td><td>" + statusBadge(f.status) + "</td><td>" + actions + "</td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<div class="empty">No follow-up tasks yet. Create a task linked to a prospect to see it in the queue with clear next-action reasons.</div>';
    var options = leadsData.prospects.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.company) + "</option>"; }).join("");
    var taskRows = tasksData.tasks.length
      ? '<div class="table-wrap"><table><thead><tr><th>Task</th><th>Prospect</th><th>Due</th><th>Priority</th><th>Status</th></tr></thead><tbody>' +
        tasksData.tasks.map(function (t) { return "<tr><td>" + esc(t.title) + "</td><td>" + esc(t.prospectCompany || "—") + "</td><td>" + esc(fmtDate(t.dueAt)) + "</td><td>" + esc(t.priority) + "</td><td>" + statusBadge(t.status) + "</td></tr>"; }).join("") + "</tbody></table></div>"
      : '<p class="muted">No tasks yet.</p>';
    view.innerHTML =
      '<div class="page-head"><div><h1>Tasks &amp; follow-ups</h1><p>Review queue only. Nothing is sent automatically. ' + esc(followData.note) + "</p></div></div>" +
      '<div id="tasks-msg"></div>' +
      (followData.automationPaused ? '<div class="alert alert-warn">Automation is paused. Follow-ups are blocked until it resumes.</div>' : "") +
      '<section class="panel" style="margin-bottom:16px"><h3>Follow-up queue</h3>' + queue + "</section>" +
      '<section class="panel" style="margin-bottom:16px"><h3>Create a task</h3><form id="task-form" class="form-grid">' +
      '<div class="grid grid-2"><div class="field"><label for="t-title">Title *</label><input id="t-title" required maxlength="200"></div>' +
      '<div class="field"><label for="t-lead">Prospect</label><select id="t-lead"><option value="">No prospect</option>' + options + "</select></div>" +
      '<div class="field"><label for="t-due">Due (UTC) *</label><input id="t-due" type="datetime-local" required></div>' +
      '<div class="field"><label for="t-priority">Priority</label><select id="t-priority"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select></div></div>' +
      '<div><button class="btn" type="submit">Create task</button></div></form></section>' +
      "<h3>All tasks</h3>" + taskRows;
    bindOptional("task-form", "submit", async function (ev) {
      ev.preventDefault();
      var due = byId("t-due").value ? new Date(byId("t-due").value + "Z").toISOString() : "";
      try {
        await api("/api/tasks", { method: "POST", body: { title: byId("t-title").value, prospectId: byId("t-lead").value || undefined, dueAt: due, priority: byId("t-priority").value } });
        renderRoute();
      } catch (err) { showMessage("tasks-msg", err.message, "error"); }
    });
    on(view, "[data-task]", "click", async function (ev) {
      var btn = ev.currentTarget;
      try {
        await api("/api/tasks/" + encodeURIComponent(btn.getAttribute("data-task")), { method: "PATCH", body: { status: btn.getAttribute("data-action") } });
        renderRoute();
      } catch (err) { showMessage("tasks-msg", err.message, "error"); }
    });
  };

  views.reports = async function (view) {
    var query = state.reportQuery || "";
    var data = null;
    var msg = "";
    try { data = await api("/api/reports" + query); } catch (err) { msg = '<div class="alert alert-danger">' + esc(err.message) + "</div>"; }
    var html = '<div class="page-head"><div><h1>Reports</h1><p>Truthful funnel metrics computed only from this workspace\u2019s rows.</p></div></div>' +
      '<div id="report-msg">' + msg + "</div>" +
      '<form id="report-form" class="inline-form" style="margin-bottom:16px">' +
      '<div class="field"><label for="rep-from">From (UTC)</label><input id="rep-from" type="date"></div>' +
      '<div class="field"><label for="rep-to">To (UTC)</label><input id="rep-to" type="date"></div>' +
      '<button class="btn" type="submit">Run report</button></form>';
    if (data) {
      var f = data.funnel;
      var r = data.report;
      html += (data.quotaLimited ? '<div class="alert alert-warn">Monthly report quota reached. This report is shown read-only and was not counted.</div>' : "") +
        '<p class="muted small">Period: ' + esc(fmtDate(data.period.start)) + " &rarr; " + esc(fmtDate(data.period.end)) + "</p>" +
        '<div class="metric-grid">' +
        '<div class="metric"><small>Imported</small><strong>' + f.imported + "</strong></div>" +
        '<div class="metric"><small>Qualified</small><strong>' + f.qualified + "</strong></div>" +
        '<div class="metric"><small>Drafts approved (not sent)</small><strong>' + f.draftsApprovedNotSent + "</strong></div>" +
        '<div class="metric"><small>Contacted (sent)</small><strong>' + f.contacted + "</strong></div>" +
        '<div class="metric"><small>Replied</small><strong>' + f.replied + "</strong></div>" +
        '<div class="metric"><small>Interested</small><strong>' + f.interested + "</strong></div>" +
        '<div class="metric"><small>Converted customers</small><strong>' + f.converted + "</strong></div>" +
        '<div class="metric"><small>Suppressed</small><strong>' + f.suppressed + "</strong></div>" +
        '<div class="metric"><small>Failed / excluded</small><strong>' + f.failed + "</strong></div>" +
        "</div>" +
        '<div class="grid grid-2"><section class="panel"><h3>Metric definitions</h3><ul class="list">' +
        Object.keys(data.definitions).map(function (k) { return "<li><strong>" + esc(k) + ":</strong> " + esc(data.definitions[k]) + "</li>"; }).join("") + "</ul></section>" +
        '<section class="panel"><h3>Recommendations for human review</h3>' +
        (data.recommendations.length ? '<ul class="list">' + data.recommendations.map(function (rec) { return '<li><span class="badge badge-warn">' + esc(rec.priority) + "</span> <strong>" + esc(rec.subject) + "</strong><br>" + esc(rec.reason) + '<br><span class="muted small">' + esc(rec.suggestedAction) + "</span></li>"; }).join("") + "</ul>" : '<p class="muted">No recommendations for this period.</p>') +
        "</section></div>" +
        '<p class="muted small" style="margin-top:12px">' + esc(data.scopeNote) + "</p>";
    }
    view.innerHTML = html;
    bindOptional("report-form", "submit", function (ev) {
      ev.preventDefault();
      var from = byId("rep-from").value;
      var to = byId("rep-to").value;
      var params = [];
      if (from) params.push("from=" + encodeURIComponent(new Date(from + "T00:00:00.000Z").toISOString()));
      if (to) params.push("to=" + encodeURIComponent(new Date(to + "T23:59:59.999Z").toISOString()));
      state.reportQuery = params.length ? "?" + params.join("&") : "";
      renderRoute();
    });
  };

  views.integrations = async function (view) {
    var data = await api("/api/integrations");
    view.innerHTML = '<div class="page-head"><div><h1>Integrations</h1><p>Honest connection status. No provider is enabled unless the operator configures and approves it.</p></div></div>' +
      '<div class="grid grid-2">' + data.integrations.map(function (i) {
        return '<section class="panel"><div class="row-between"><h3>' + esc(i.name) + "</h3>" + statusBadge(i.status === "configured" ? "active" : "not_configured") + "</div><p>" + esc(i.detail) + '</p><p class="muted small">Status: ' + esc(i.status) + (i.outboundSending ? " &middot; outbound sending: " + esc(i.outboundSending) : "") + "</p></section>";
      }).join("") + "</div>";
  };

  views.billing = async function (view) {
    var data = await api("/api/usage");
    var metrics = ["prospects", "campaignDrafts", "reports"];
    view.innerHTML = '<div class="page-head"><div><h1>Usage &amp; billing</h1><p>Plan limits, server-side metering, and reset date.</p></div></div>' +
      '<div class="alert alert-warn">' + esc(data.billing.message) + "</div>" +
      '<div class="grid grid-2" style="margin-bottom:16px">' +
      '<section class="panel"><h3>Current plan: ' + esc(data.plan.name) + '</h3><p class="price">$' + data.plan.priceMonthlyUsd + '<small>/month (default price)</small></p><p class="muted small">Billing period ' + esc(data.period.month) + " &middot; resets " + esc(fmtDate(data.period.resetAt)) + "</p></section>" +
      '<section class="panel"><h3>This month\u2019s usage</h3><div class="table-wrap"><table><thead><tr><th>Metric</th><th>Used</th><th>Limit</th><th>Remaining</th></tr></thead><tbody>' +
      metrics.map(function (m) { var item = data.usage[m]; return "<tr><td>" + esc(m) + "</td><td>" + item.used + "</td><td>" + item.limit + "</td><td>" + item.remaining + (item.exceeded ? ' <span class="badge badge-danger">exceeded</span>' : "") + "</td></tr>"; }).join("") + "</tbody></table></div></section></div>" +
      "<h3>Available plans</h3>" +
      '<div class="grid grid-3">' + data.catalog.map(function (p) {
        return '<article class="card price-card"><h3>' + esc(p.name) + '</h3><div class="price">$' + p.priceMonthlyUsd + '<small>/month</small></div><ul class="plan-list"><li>' + p.quotas.prospects + " prospects / month</li><li>" + p.quotas.campaignDrafts + " drafts / month</li><li>" + p.quotas.reports + ' reports / month</li></ul><span class="badge">Billing setup required</span></article>';
      }).join("") + "</div>" +
      '<p class="muted small" style="margin-top:12px">' + esc(data.note) + "</p>";
  };

  views.settings = async function (view) {
    var [data, meData] = await Promise.all([api("/api/workspace"), api("/api/me")]);
    var s = data.settings;
    var canManage = data.canManage;
    var workspaces = meData.workspaces || [];
    var memberRows = data.members.map(function (m) {
      var isSelf = m.userId === state.me.user.id;
      var actions = "";
      if (canManage && !isSelf && m.role !== "owner") {
        actions += '<select data-role-for="' + esc(m.userId) + '" style="padding:6px;border-radius:7px;background:#0b1328;color:var(--text);border:1px solid #35415f"><option value="admin"' + (m.role === "admin" ? " selected" : "") + '>admin</option><option value="member"' + (m.role === "member" ? " selected" : "") + '>member</option><option value="viewer"' + (m.role === "viewer" ? " selected" : "") + '>viewer</option></select> <button class="btn btn-secondary btn-small" data-member="' + esc(m.userId) + '" data-action="change_role" type="button">Save role</button>';
        if (m.status === "active") actions += ' <button class="btn btn-secondary btn-small" data-member="' + esc(m.userId) + '" data-action="suspend" type="button">Suspend</button>';
        else actions += ' <button class="btn btn-secondary btn-small" data-member="' + esc(m.userId) + '" data-action="reactivate" type="button">Reactivate</button>';
        actions += ' <button class="btn btn-danger btn-small" data-member="' + esc(m.userId) + '" data-action="remove" type="button">Remove</button>';
      }
      return "<tr><td>" + esc(m.email) + (isSelf ? ' <span class="badge">you</span>' : "") + "</td><td>" + statusBadge(m.role) + "</td><td>" + statusBadge(m.status) + "</td><td>" + actions + "</td></tr>";
    }).join("");
    var inviteRows = data.invitations.length
      ? '<div class="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Expires</th><th></th></tr></thead><tbody>' +
        data.invitations.map(function (inv) { return "<tr><td>" + esc(inv.email) + "</td><td>" + esc(inv.role) + "</td><td>" + statusBadge(inv.status) + "</td><td>" + esc(fmtDate(inv.expiresAt)) + "</td><td>" + (inv.status === "pending" ? '<button class="btn btn-secondary btn-small" data-revoke="' + esc(inv.id) + '" type="button">Revoke</button>' : "") + "</td></tr>"; }).join("") + "</tbody></table></div>"
      : '<p class="muted">No invitations yet.</p>';
    view.innerHTML =
      '<div class="page-head"><div><h1>Workspace settings</h1><p>' + esc(data.organization.name) + " &middot; your role: " + esc(data.organization.role) + "</p></div></div>" +
      '<div id="settings-msg"></div>' +
      (workspaces.length > 1 ? '<section class="panel" style="margin-bottom:16px"><h3>Your workspaces</h3><div class="row">' + workspaces.map(function (w) { return w.active ? '<span class="badge badge-ok">' + esc(w.name) + "</span>" : '<button class="btn btn-secondary btn-small" data-switch="' + esc(w.id) + '" type="button">Switch to ' + esc(w.name) + "</button>"; }).join("") + "</div></section>" : "") +
      '<div class="grid grid-2">' +
      '<section class="panel"><h3>Workspace name</h3><form id="org-form" class="inline-form"><div class="field"><label for="org-name">Name</label><input id="org-name" value="' + esc(data.organization.name) + '" maxlength="160" required></div><button class="btn" type="submit"' + (canManage ? "" : " disabled") + ">Save</button></form>" +
      '<h3 style="margin-top:16px">Automation</h3><p class="muted small">Pausing stops campaign drafts, approvals, and follow-up actions for this workspace. It does not delete data.</p>' +
      '<button class="btn ' + (s.automationPaused ? "" : "btn-secondary") + ' btn-small" id="automation-btn" type="button"' + (canManage ? "" : " disabled") + ">" + (s.automationPaused ? "Resume automation" : "Pause automation") + "</button>" +
      (data.platform.outreachPaused ? '<p class="muted small" style="margin-top:10px">Outreach is also paused platform-wide by the administrator.</p>' : "") + "</section>" +
      '<section class="panel"><h3>Business profile</h3><form id="settings-form" class="form-grid">' +
      '<div class="field"><label for="s-biz">Business name</label><input id="s-biz" value="' + esc(s.businessName) + '" maxlength="160"></div>' +
      '<div class="field"><label for="s-web">Website</label><input id="s-web" type="url" value="' + esc(s.website) + '"></div>' +
      '<div class="grid grid-2"><div class="field"><label for="s-ind">Industry</label><input id="s-ind" value="' + esc(s.industry) + '" maxlength="120"></div><div class="field"><label for="s-country">Country</label><input id="s-country" value="' + esc(s.country) + '" maxlength="120"></div></div>' +
      '<div class="field"><label for="s-target">Target customer</label><input id="s-target" value="' + esc(s.targetCustomer) + '" maxlength="500"></div>' +
      '<div class="field"><label for="s-value">Value proposition</label><textarea id="s-value" maxlength="500">' + esc(s.valueProposition) + '</textarea><span class="hint">Used as your offer in campaign drafts. Max 500 characters.</span></div>' +
      '<div class="field"><label for="s-tz">Timezone</label><input id="s-tz" value="' + esc(s.timezone) + '" maxlength="64"></div>' +
      '<div><button class="btn" type="submit">Save settings</button></div></form></section></div>' +
      '<section class="panel" style="margin-top:16px"><h3>Members</h3><div class="table-wrap"><table><thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>' + memberRows + "</tbody></table></div></section>" +
      (canManage ? '<section class="panel" style="margin-top:16px"><h3>Invitations</h3><form id="invite-form" class="inline-form" style="margin-bottom:12px"><div class="field"><label for="inv-email">Email</label><input id="inv-email" type="email" required></div><div class="field" style="max-width:160px"><label for="inv-role">Role</label><select id="inv-role"><option value="member">member</option><option value="admin">admin</option><option value="viewer">viewer</option></select></div><button class="btn" type="submit">Create invite link</button></form><div id="invite-result"></div>' + inviteRows + "</section>" : "") +
      '<section class="panel" style="margin-top:16px"><h3>Account &amp; privacy</h3>' +
      '<p>Email: <strong>' + esc(meData.user.email) + "</strong> " + (meData.user.emailVerified ? '<span class="badge badge-ok">verified</span>' : '<span class="badge badge-warn">not verified</span>') + "</p>" +
      (meData.user.emailVerified ? "" : '<div class="row" style="margin-bottom:10px"><button class="btn btn-secondary btn-small" id="verify-request-btn" type="button">Send verification email</button></div>') +
      '<div class="row" style="margin-bottom:16px"><button class="btn btn-secondary btn-small" id="export-btn" type="button">Export account data (JSON)</button><a class="btn btn-secondary btn-small" href="/api/leads/export" download>Export prospects (CSV)</a></div>' +
      '<h3>Delete account</h3><p class="muted small">This removes your account, owned workspace data, prospects, campaigns, notes, and tasks. Workspaces that still have other active members cannot be deleted until ownership is transferred or members are removed.</p>' +
      '<form id="delete-form" class="inline-form"><div class="field" style="max-width:220px"><label for="del-password">Password</label><input id="del-password" type="password" autocomplete="current-password" required></div><div class="field" style="max-width:180px"><label for="del-confirm">Type DELETE</label><input id="del-confirm" required></div><button class="btn btn-danger" type="submit">Delete account</button></form></section>';

    bindOptional("org-form", "submit", async function (ev) {
      ev.preventDefault();
      try { await api("/api/workspace", { method: "PATCH", body: { name: byId("org-name").value } }); renderRoute(); }
      catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    bindOptional("automation-btn", "click", async function () {
      try { await api("/api/workspace/automation", { method: "POST", body: { paused: !s.automationPaused } }); state.me = await api("/api/me"); renderRoute(); }
      catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    bindOptional("settings-form", "submit", async function (ev) {
      ev.preventDefault();
      try {
        await api("/api/workspace/settings", { method: "PATCH", body: {
          businessName: byId("s-biz").value, website: byId("s-web").value, industry: byId("s-ind").value,
          country: byId("s-country").value, targetCustomer: byId("s-target").value, valueProposition: byId("s-value").value, timezone: byId("s-tz").value
        } });
        renderRoute();
      } catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    on(view, "[data-member]", "click", async function (ev) {
      var btn = ev.currentTarget;
      var userId = btn.getAttribute("data-member");
      var action = btn.getAttribute("data-action");
      var payload = { action: action };
      if (action === "change_role") {
        var select = view.querySelector('[data-role-for="' + userId + '"]');
        payload.newRole = select ? select.value : "";
      }
      if (action === "remove" && !window.confirm("Remove this member from the workspace?")) return;
      try { await api("/api/workspace/members/" + encodeURIComponent(userId), { method: "PATCH", body: payload }); renderRoute(); }
      catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    bindOptional("invite-form", "submit", async function (ev) {
      ev.preventDefault();
      try {
        var result = await api("/api/workspace/invitations", { method: "POST", body: { email: byId("inv-email").value, role: byId("inv-role").value } });
        renderRoute();
        var box = byId("invite-result");
        if (box) box.innerHTML = '<div class="alert alert-ok">Invite link created. Copy it now; it is shown only once:<div class="code-box" id="invite-link-box">' + esc(result.inviteUrl) + '</div><button class="btn btn-secondary btn-small" id="copy-invite" type="button">Copy link</button></div>';
        bindOptional("copy-invite", "click", function () {
          if (navigator.clipboard) navigator.clipboard.writeText(result.inviteUrl).then(function () { showMessage("invite-result", "Invite link copied.", "ok"); });
        });
      } catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    on(view, "[data-revoke]", "click", async function (ev) {
      try { await api("/api/workspace/invitations/" + encodeURIComponent(ev.currentTarget.getAttribute("data-revoke")) + "/revoke", { method: "POST", body: {} }); renderRoute(); }
      catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    on(view, "[data-switch]", "click", async function (ev) {
      try { await api("/api/workspace/switch", { method: "POST", body: { organizationId: ev.currentTarget.getAttribute("data-switch") } }); window.location.reload(); }
      catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    bindOptional("verify-request-btn", "click", async function () {
      try {
        var result = await api("/api/auth/email/verify/request", { method: "POST", body: {} });
        showMessage("settings-msg", result.message || (result.alreadyVerified ? "Email is already verified." : "Verification email requested."), result.sent ? "ok" : "warn");
      } catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    bindOptional("export-btn", "click", async function () {
      try {
        var res = await fetch("/api/account/export", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "x-csrf-token": csrfToken() }, body: "{}" });
        if (!res.ok) { var d = null; try { d = await res.json(); } catch (e) {} throw new Error((d && d.error) || "Export failed"); }
        var blob = await res.blob();
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url; a.download = "ai-business-growth-agent-export.json"; document.body.appendChild(a); a.click(); a.remove();
        URL.revokeObjectURL(url);
      } catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
    bindOptional("delete-form", "submit", async function (ev) {
      ev.preventDefault();
      if (!window.confirm("Permanently delete your account and owned workspace data?")) return;
      try {
        await api("/api/account/delete", { method: "POST", body: { password: byId("del-password").value, confirm: byId("del-confirm").value } });
        window.location.href = "/";
      } catch (err) { showMessage("settings-msg", err.message, "error"); }
    });
  };

  document.addEventListener("DOMContentLoaded", function () {
    if (page === "login") initLogin();
    else if (page === "signup") initSignup();
    else if (page === "forgot") initForgot();
    else if (page === "reset") initReset();
    else if (page === "verify") initVerify();
    else if (page === "invite") initInvite();
    else if (page === "app") initApp();
  });
})();
`;
