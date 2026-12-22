export const ADMIN_JS = String.raw`
(function () {
  "use strict";
  var KEY_STORAGE = "abga_admin_key";
  var currentTab = "overview";

  function byId(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function message(text, kind) {
    var el = byId("admin-message");
    if (!text) { el.innerHTML = ""; return; }
    el.innerHTML = '<div class="alert ' + (kind === "error" ? "alert-danger" : kind === "ok" ? "alert-ok" : "alert-warn") + '">' + esc(text) + "</div>";
  }
  function adminKey() { return sessionStorage.getItem(KEY_STORAGE) || ""; }
  async function adminApi(path, options) {
    options = options || {};
    var headers = { "x-admin-key": adminKey() };
    var init = { method: options.method || "GET", headers: headers };
    if (options.body !== undefined) { headers["content-type"] = "application/json"; init.body = JSON.stringify(options.body); }
    var response = await fetch(path, init);
    var data = null;
    try { data = await response.json(); } catch (e) { data = null; }
    if (!response.ok) {
      var err = new Error((data && data.error) || ("Request failed (" + response.status + ")"));
      err.status = response.status;
      throw err;
    }
    return data;
  }
  function fmt(value) { if (!value) return ""; var d = new Date(value); return isNaN(d.getTime()) ? String(value) : d.toISOString().slice(0, 19).replace("T", " ") + " UTC"; }
  function table(headers, rows) {
    if (!rows.length) return '<div class="empty">No records.</div>';
    return '<div class="table-wrap"><table><thead><tr>' + headers.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }

  async function loadTab() {
    if (!adminKey()) { byId("admin-content").innerHTML = '<p class="muted">Connect with the admin key to view platform data.</p>'; return; }
    var content = byId("admin-content");
    content.innerHTML = '<p class="muted">Loading…</p>';
    var tabs = byId("admin-tabs").querySelectorAll("button");
    for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle("active", tabs[i].getAttribute("data-tab") === currentTab);
    try {
      if (currentTab === "overview") {
        var data = await adminApi("/api/admin/overview");
        var c = data.counts;
        content.innerHTML =
          '<div class="metric-grid">' +
          '<div class="metric"><small>Users</small><strong>' + c.users + "</strong></div>" +
          '<div class="metric"><small>Organizations</small><strong>' + c.organizations + "</strong></div>" +
          '<div class="metric"><small>Prospects</small><strong>' + c.prospects + "</strong></div>" +
          '<div class="metric"><small>Campaigns</small><strong>' + c.campaigns + "</strong></div>" +
          '<div class="metric"><small>Tasks</small><strong>' + c.tasks + "</strong></div>" +
          '<div class="metric"><small>Suppressions</small><strong>' + c.suppressions + "</strong></div>" +
          '<div class="metric"><small>Replies</small><strong>' + c.replies + "</strong></div>" +
          '<div class="metric"><small>Active sessions</small><strong>' + c.activeSessions + "</strong></div>" +
          '<div class="metric"><small>Founding seats verified</small><strong>' + c.foundingPaid + "</strong></div>" +
          '<div class="metric"><small>Payment claims pending</small><strong>' + c.foundingClaims + "</strong></div>" +
          '<div class="metric"><small>AI workflows</small><strong>' + c.aiWorkflows + "</strong></div>" +
          '<div class="metric"><small>AI agent runs</small><strong>' + c.aiRuns + "</strong></div></div>" +
          '<div class="grid grid-2"><section class="panel"><h3>System health</h3><ul class="list">' +
          "<li>Database: <strong>" + esc(data.system.database) + "</strong></li><li>KV: <strong>" + esc(data.system.kv) + "</strong></li>" +
          "<li>Durable agent: <strong>" + esc(data.system.durableAgent) + "</strong></li><li>Schema: <strong>" + esc(data.system.schema) + "</strong>" + (data.system.missingTables.length ? " (" + esc(data.system.missingTables.join(", ")) + ")" : "") + "</li>" +
          "<li>Outreach pause: <strong>" + (data.controls.outreachPaused ? "paused" : "active") + "</strong></li><li>Background jobs: <strong>" + (data.controls.jobsPaused ? "paused" : "active") + "</strong></li></ul></section>" +
          '<section class="panel"><h3>Integrations (status only, no secrets)</h3><ul class="list">' +
          "<li>AI: " + esc(data.integrations.ai) + " (model: " + esc(data.integrations.aiModel) + ")</li><li>Email: " + esc(data.integrations.email) + "</li><li>Payments: " + esc(data.integrations.payments) + "</li><li>Durable agent: " + esc(data.integrations.durableAgent) + "</li></ul>" +
          "<p class=\"muted small\">Usage " + esc(data.usageThisMonth.month) + ": prospects " + data.usageThisMonth.prospects + ", drafts " + data.usageThisMonth.campaignDrafts + ", reports " + data.usageThisMonth.reports + ". Audit events: " + c.auditEvents + ".</p></section></div>";
      } else if (currentTab === "organizations") {
        var orgs = await adminApi("/api/admin/organizations?limit=100");
        content.innerHTML = "<h3>Organizations (usage for " + esc(orgs.month) + ")</h3>" + table(
          ["Organization", "Plan", "Owner", "Members", "Prospects", "Campaigns", "Usage (prospects / drafts / reports / AI runs)", "Change plan"],
          orgs.organizations.map(function (o) {
            var select = '<select data-plan-for="' + esc(o.id) + '"><option value="starter"' + (o.plan === "starter" ? " selected" : "") + '>starter</option><option value="pro"' + (o.plan === "pro" ? " selected" : "") + '>pro</option><option value="agency"' + (o.plan === "agency" ? " selected" : "") + '>agency</option></select> <button class="btn btn-secondary btn-small" type="button" data-plan-set="' + esc(o.id) + '">Save</button>';
            return ["<strong>" + esc(o.name) + '</strong><br><span class="muted small">' + esc(o.id) + "</span>", esc(o.plan), esc(o.ownerEmail || "—"), o.activeMembers, o.prospects, o.campaigns, o.usage.prospects + " / " + o.usage.campaignDrafts + " / " + o.usage.reports + " / " + (o.usage.aiRuns || 0), select];
          })
        ) + '<p class="muted small">Founding 100 access grants Agency limits until it expires, even if the stored plan is lower.</p>';
        var planButtons = content.querySelectorAll("[data-plan-set]");
        for (var pj = 0; pj < planButtons.length; pj++) {
          planButtons[pj].addEventListener("click", async function (ev) {
            var orgId = ev.currentTarget.getAttribute("data-plan-set");
            var selectEl = content.querySelector('[data-plan-for="' + orgId + '"]');
            if (!selectEl) return;
            try {
              var res = await adminApi("/api/admin/organizations/" + encodeURIComponent(orgId) + "/plan", { method: "PATCH", body: { plan: selectEl.value } });
              message(res.message || "Plan updated.", "ok"); loadTab();
            } catch (err) { message(err.message, "error"); }
          });
        }
      } else if (currentTab === "users") {
        var users = await adminApi("/api/admin/users?limit=100");
        content.innerHTML = "<h3>Users</h3>" + table(
          ["Email", "Verified", "Created", "Memberships", "Actions"],
          users.users.map(function (u) {
            return [esc(u.email), u.emailVerified ? '<span class="badge badge-ok">verified</span>' : '<span class="badge badge-warn">unverified</span>', esc(fmt(u.createdAt)), u.memberships,
              u.emailVerified ? "" : '<button class="btn btn-secondary btn-small" data-verify="' + esc(u.id) + '" type="button">Mark email verified</button>'];
          })
        ) + '<p class="muted small">Marking an email verified is an owner action for test or support accounts when email delivery is not configured.</p>';
        var buttons = content.querySelectorAll("[data-verify]");
        for (var j = 0; j < buttons.length; j++) {
          buttons[j].addEventListener("click", async function (ev) {
            try { await adminApi("/api/admin/users/" + encodeURIComponent(ev.currentTarget.getAttribute("data-verify")) + "/verify-email", { method: "POST", body: {} }); message("User email marked verified.", "ok"); loadTab(); }
            catch (err) { message(err.message, "error"); }
          });
        }
      } else if (currentTab === "payments") {
        var pay = await adminApi("/api/admin/payments?limit=200");
        content.innerHTML = '<div class="alert alert-info">Founding 100 seats: ' + pay.availability.confirmedPaid + ' / ' + pay.availability.capacity + ' verified, ' + pay.availability.remaining + ' remaining. Paid invoices: ' + pay.paidInvoices + '.</div>' +
          '<p class="muted small">Manual PayPal.Me verification: before clicking Verify, open the merchant PayPal account and match the transaction ID, amount USD 149.00, and payment date. Clicking Verify is your attestation that you checked all three. A claim never grants access on its own.</p>' +
          table(["Submitted", "Workspace", "Owner", "PayPal transaction ID", "Status", "Seat", "Access until", "Actions"],
            pay.payments.map(function (p) {
              var actions = "";
              if (p.status === "review") actions += '<button class="btn btn-small" type="button" data-pay-verify="' + esc(p.id) + '">Verify payment</button> ';
              if (p.status === "completed") actions += '<button class="btn btn-danger btn-small" type="button" data-pay-release="' + esc(p.id) + '">Release seat</button>';
              return [esc(fmt(p.createdAt)), esc(p.organizationName || "—") + '<br><span class="muted small">' + esc(p.organizationId || "") + '</span>', esc(p.ownerEmail || "—"), '<span class="code-box">' + esc(p.providerTransactionId) + '</span><br><span class="muted small">Paid claim: ' + esc(fmt(p.paidAt)) + '</span>', '<span class="badge">' + esc(p.status) + '</span>', p.seatNumber === null ? "—" : p.seatNumber, p.accessExpiresAt ? esc(fmt(p.accessExpiresAt)) : "—", actions];
            })
          );
        var verifyButtons = content.querySelectorAll("[data-pay-verify]");
        for (var vj = 0; vj < verifyButtons.length; vj++) {
          verifyButtons[vj].addEventListener("click", async function (ev) {
            var id = ev.currentTarget.getAttribute("data-pay-verify");
            var paidAt = window.prompt("Optional: verified PayPal payment date-time in ISO format (leave empty to use the claimed date)", "");
            if (paidAt === null) return;
            var note = window.prompt("Verification note (optional)", "") || "";
            var ok = window.confirm("Confirm ALL three checks: (1) I matched this transaction ID in the merchant PayPal account, (2) the amount received is USD 149.00, (3) Founding 100 is one-time with no auto-renew. Grant the seat?");
            if (!ok) return;
            try {
              var body = { confirmedInPaypal: true, amountMatches: true, noAutoRenewAcknowledged: true, note: note };
              if (paidAt.trim()) body.paidAt = paidAt.trim();
              var res = await adminApi("/api/admin/payments/" + encodeURIComponent(id) + "/verify", { method: "POST", body: body });
              message(res.message, "ok"); loadTab();
            } catch (err) { message(err.message, "error"); }
          });
        }
        var releaseButtons = content.querySelectorAll("[data-pay-release]");
        for (var rj = 0; rj < releaseButtons.length; rj++) {
          releaseButtons[rj].addEventListener("click", async function (ev) {
            var id = ev.currentTarget.getAttribute("data-pay-release");
            var status = window.prompt("Release status: refunded, reversed, or disputed", "refunded");
            if (!status) return;
            var rnote = window.prompt("Note (optional)", "") || "";
            if (!window.confirm("Release this seat, void the invoice, and end Founding access for this workspace?")) return;
            try {
              var res = await adminApi("/api/admin/payments/" + encodeURIComponent(id) + "/release", { method: "POST", body: { status: status.trim(), note: rnote } });
              message(res.message, "ok"); loadTab();
            } catch (err) { message(err.message, "error"); }
          });
        }
      } else if (currentTab === "ai") {
        var ai = await adminApi("/api/admin/ai-usage");
        var t = ai.totals;
        content.innerHTML = '<div class="metric-grid">' +
          '<div class="metric"><small>Agent runs</small><strong>' + t.runs + '</strong></div>' +
          '<div class="metric"><small>Completed</small><strong>' + t.completed + '</strong></div>' +
          '<div class="metric"><small>Failed</small><strong>' + t.failed + '</strong></div>' +
          '<div class="metric"><small>Estimated tokens</small><strong>' + t.estimatedTokens + '</strong></div>' +
          '<div class="metric"><small>Avg latency (ms)</small><strong>' + t.avgLatencyMs + '</strong></div>' +
          '<div class="metric"><small>Workflows (done / failed / active)</small><strong>' + ai.workflows.completed + " / " + ai.workflows.failed + " / " + ai.workflows.inProgress + '</strong></div></div>' +
          '<div class="grid grid-2"><section class="panel"><h3>By agent and model</h3>' + table(["Agent", "Model", "Runs", "Failed", "Est. tokens", "Avg ms"], (ai.byAgent || []).map(function (a) { return [esc(a.agentKey), esc(a.model), a.runs, a.failed, a.estimatedTokens, a.avgLatencyMs]; })) + '</section>' +
          '<section class="panel"><h3>By workspace</h3>' + table(["Workspace", "Runs", "Failed", "Est. tokens"], (ai.byOrganization || []).map(function (o) { return [esc(o.organizationName || o.organizationId), o.runs, o.failed, o.estimatedTokens]; })) + '</section></div>' +
          '<section class="panel" style="margin-top:16px"><h3>Recent failures</h3>' + table(["Time", "Workspace", "Agent", "Model", "Error code", "Latency ms"], (ai.recentFailures || []).map(function (f) { return [esc(fmt(f.createdAt)), esc(f.organizationId), esc(f.agentKey), esc(f.model), esc(f.errorCode || "—"), f.latencyMs]; })) + '</section>' +
          '<p class="muted small">' + esc(ai.tokenNote) + ' Month ' + esc(ai.month) + ' metered AI runs: ' + ai.monthUsage.used + '. Cloudflare Observability logs carry request ids, status, duration, and error names; no secrets or prospect data are logged.</p>';
      } else if (currentTab === "audit") {
        var audit = await adminApi("/api/admin/audit?limit=200");
        content.innerHTML = "<h3>Audit events</h3>" + table(
          ["Time", "Action", "Organization", "Actor", "Resource", "Metadata"],
          audit.events.map(function (e) {
            return [esc(fmt(e.createdAt)), esc(e.action), esc(e.organizationName || "—"), esc(e.actorType) + (e.actorUserId ? " (" + esc(e.actorUserId) + ")" : ""), esc(e.resourceType || "") + (e.resourceId ? " " + esc(e.resourceId) : ""), e.metadata ? '<span class="code-box">' + esc(JSON.stringify(e.metadata)) + "</span>" : ""];
          })
        );
      } else if (currentTab === "controls") {
        var controls = await adminApi("/api/admin/controls");
        var ctrl = controls.controls;
        content.innerHTML = '<div class="grid grid-2"><section class="panel"><h3>Pause all outreach</h3><p class="muted">Blocks campaign draft generation, campaign approval, and follow-up actions for every workspace.</p><p>Status: <strong>' + (ctrl.outreachPaused ? "PAUSED" : "ACTIVE") + '</strong></p><button class="btn ' + (ctrl.outreachPaused ? "" : "btn-danger") + '" id="toggle-outreach" type="button">' + (ctrl.outreachPaused ? "Resume outreach" : "Pause all outreach") + "</button></section>" +
          '<section class="panel"><h3>Pause all background jobs</h3><p class="muted">Blocks the durable operations agent endpoint. Metadata-only queue foundation, no customer data is processed.</p><p>Status: <strong>' + (ctrl.jobsPaused ? "PAUSED" : "ACTIVE") + '</strong></p><button class="btn ' + (ctrl.jobsPaused ? "" : "btn-danger") + '" id="toggle-jobs" type="button">' + (ctrl.jobsPaused ? "Resume background jobs" : "Pause all background jobs") + "</button></section></div>" +
          '<p class="muted small" style="margin-top:12px">Every control change is written to the platform audit log. No secret values are ever displayed here.</p>';
        byId("toggle-outreach").addEventListener("click", async function () {
          try { await adminApi("/api/admin/controls", { method: "POST", body: { pauseOutreach: !ctrl.outreachPaused } }); message("Outreach control updated.", "ok"); loadTab(); }
          catch (err) { message(err.message, "error"); }
        });
        byId("toggle-jobs").addEventListener("click", async function () {
          try { await adminApi("/api/admin/controls", { method: "POST", body: { pauseJobs: !ctrl.jobsPaused } }); message("Background job control updated.", "ok"); loadTab(); }
          catch (err) { message(err.message, "error"); }
        });
      } else if (currentTab === "discovery") {
        var dr = await adminApi("/api/admin/discovery-runs?limit=100");
        content.innerHTML = "<h3>Discovery runs</h3>" + table(["Started", "Organization", "Source", "Country", "Status", "Fetched", "Accepted", "Rejected", "Imported", "Error"], dr.runs.map(function (r) { return [esc(fmt(r.startedAt)), esc(r.organizationName || "—"), esc(r.source), esc(r.country || "—"), esc(r.status), r.fetchedCount, r.acceptedCount, r.rejectedCount, r.importedCount, esc(r.errorCode || "")]; }));
      } else if (currentTab === "leads") {
        var ld = await adminApi("/api/admin/leads?limit=200");
        content.innerHTML = "<h3>Leads (platform-wide)</h3>" + table(["Created", "Organization", "Company", "Contact", "Email", "Country", "Contact permitted", "Status", "Score", "Source"], ld.leads.map(function (l) { return [esc(fmt(l.createdAt)), esc(l.organizationName || "—"), esc(l.company), esc(l.contactName || "—"), esc(l.email || "—"), esc(l.country || "—"), l.contactPermitted ? "yes" : "no", esc(l.status), l.score === null ? "—" : l.score, esc(l.source || "")]; }));
      } else if (currentTab === "verification") {
        var vdr = await adminApi("/api/admin/discovery-runs?limit=100");
        var vld = await adminApi("/api/admin/leads?limit=200");
        var verified = vld.leads.filter(function (l) { return l.contactPermitted === false && l.email; }).length;
        content.innerHTML = "<h3>Verification summary</h3>" +
          '<div class="metric-grid"><div class="metric"><small>Discovery runs</small><strong>' + vdr.runs.length + '</strong></div><div class="metric"><small>Leads</small><strong>' + vld.leads.length + '</strong></div><div class="metric"><small>With email</small><strong>' + vld.leads.filter(function (l){return !!l.email;}).length + '</strong></div><div class="metric"><small>Contact permitted</small><strong>' + vld.leads.filter(function (l){return l.contactPermitted;}).length + '</strong></div></div>' +
          "<h3 style=\"margin-top:16px\">Recent discovery runs (verification outcomes)</h3>" + table(["Started", "Organization", "Status", "Fetched", "Accepted", "Rejected", "Imported"], vdr.runs.map(function (r) { return [esc(fmt(r.startedAt)), esc(r.organizationName || "—"), esc(r.status), r.fetchedCount, r.acceptedCount, r.rejectedCount, r.importedCount]; }));
      } else if (currentTab === "qualification") {
        var qld = await adminApi("/api/admin/leads?limit=200");
        var bands = {};
        qld.leads.forEach(function (l) { var b = (l.scoreFactors && l.scoreFactors.band) || (l.score === null ? "unscored" : "scored"); bands[b] = (bands[b] || 0) + 1; });
        content.innerHTML = "<h3>Qualification summary</h3>" +
          '<div class="metric-grid">' + Object.keys(bands).map(function (b) { return '<div class="metric"><small>' + esc(b) + '</small><strong>' + bands[b] + '</strong></div>'; }).join("") + '</div>' +
          "<h3 style=\"margin-top:16px\">Leads with scores</h3>" + table(["Organization", "Company", "Score", "Band", "Status", "Source"], qld.leads.map(function (l) { return [esc(l.organizationName || "—"), esc(l.company), l.score === null ? "—" : l.score, esc((l.scoreFactors && l.scoreFactors.band) || "—"), esc(l.status), esc(l.source || "")]; }));
      } else if (currentTab === "emailgen") {
        var ecm = await adminApi("/api/admin/campaigns?limit=100");
        content.innerHTML = "<h3>Campaigns & generated messages</h3>" + table(["Created", "Organization", "Campaign", "Status", "Messages", "Sent"], ecm.campaigns.map(function (c) { return [esc(fmt(c.createdAt)), esc(c.organizationName || "—"), esc(c.name), esc(c.status), c.messageCount, c.sentCount]; }));
      } else if (currentTab === "campaigns") {
        var cmp = await adminApi("/api/admin/campaigns?limit=100");
        content.innerHTML = "<h3>Campaigns (platform-wide)</h3>" + table(["Created", "Organization", "Campaign", "Status", "Messages", "Sent"], cmp.campaigns.map(function (c) { return [esc(fmt(c.createdAt)), esc(c.organizationName || "—"), esc(c.name), esc(c.status), c.messageCount, c.sentCount]; }));
      } else if (currentTab === "sending") {
        var sq = await adminApi("/api/admin/sending-queue?limit=200");
        content.innerHTML = "<h3>Sending queue (platform-wide)</h3>" + table(["Created", "Organization", "Recipient", "Subject", "Status", "Attempts", "Sent at", "Provider id", "Error"], sq.queue.map(function (q) { return [esc(fmt(q.createdAt)), esc(q.organizationName || "—"), esc(q.toEmail), esc(q.subject), esc(q.status), q.attempts, esc(fmt(q.sentAt)), esc(q.providerMessageId || ""), esc(q.error || "")]; }));
      } else if (currentTab === "inbox") {
        var inb = await adminApi("/api/admin/inbox?limit=200");
        content.innerHTML = "<h3>Inbox & conversations (platform-wide)</h3>" + table(["Time", "Organization", "Type", "Prospect", "Campaign", "Detail"], inb.events.map(function (e) { return [esc(fmt(e.createdAt)), esc(e.organizationName || "—"), esc(e.type), esc(e.prospectId || "—"), esc(e.campaignId || "—"), esc(e.detail || "")]; }));
      } else if (currentTab === "followups") {
        var fu = await adminApi("/api/admin/follow-ups?limit=200");
        content.innerHTML = "<h3>Follow-ups (platform-wide)</h3>" + table(["Created", "Organization", "Title", "Prospect", "Due", "Priority", "Status"], fu.tasks.map(function (t) { return [esc(fmt(t.createdAt)), esc(t.organizationName || "—"), esc(t.title), esc(t.prospectId || "—"), esc(fmt(t.dueAt)), esc(t.priority), esc(t.status)]; }));
      } else if (currentTab === "analytics") {
        var an = await adminApi("/api/admin/analytics");
        var tot = an.totals;
        content.innerHTML = "<h3>Analytics & reports (real DB data)</h3>" +
          '<div class="metric-grid">' +
          '<div class="metric"><small>Prospects</small><strong>' + tot.prospects + '</strong></div>' +
          '<div class="metric"><small>Permitted</small><strong>' + tot.permittedProspects + '</strong></div>' +
          '<div class="metric"><small>Discovered</small><strong>' + tot.discovered + '</strong></div>' +
          '<div class="metric"><small>Imported</small><strong>' + tot.imported + '</strong></div>' +
          '<div class="metric"><small>Campaigns</small><strong>' + tot.campaigns + '</strong></div>' +
          '<div class="metric"><small>Messages</small><strong>' + tot.messages + '</strong></div>' +
          '<div class="metric"><small>Sent</small><strong>' + tot.sent + '</strong></div>' +
          '<div class="metric"><small>Failed</small><strong>' + tot.failed + '</strong></div>' +
          '<div class="metric"><small>Follow-ups</small><strong>' + tot.followUps + '</strong></div>' +
          '<div class="metric"><small>Replies</small><strong>' + tot.replies + '</strong></div>' +
          '<div class="metric"><small>Suppressions</small><strong>' + tot.suppressions + '</strong></div></div>' +
          "<h3 style=\"margin-top:16px\">Send status breakdown</h3>" + table(["Status", "Count"], an.sendByStatus.map(function (s) { return [esc(s.status), s.count]; }));
      } else if (currentTab === "aiagents") {
        var ag = await adminApi("/api/admin/ai-agents");
        content.innerHTML = "<h3>AI agent team panel</h3>" + table(["Agent", "Status", "Runs", "Failed", "Est. tokens", "Avg ms", "Last run"], ag.agents.map(function (a) { return [esc(a.name), esc(a.status), a.runs, a.failed, a.estimatedTokens, a.avgLatencyMs, esc(fmt(a.lastRun))]; })) +
          "<h3 style=\"margin-top:16px\">Workflows</h3>" + table(["Status", "Count"], ag.workflows.map(function (w) { return [esc(w.status), w.count]; })) +
          "<h3 style=\"margin-top:16px\">Discovery runs</h3>" + table(["Status", "Count"], ag.discoveryRuns.map(function (d) { return [esc(d.status), d.count]; }));
      } else if (currentTab === "integrations") {
        var ig = await adminApi("/api/admin/integrations");
        content.innerHTML = "<h3>Integrations (status only, no secrets)</h3>" + table(["Integration", "Status", "Detail"], ig.integrations.map(function (i) { return [esc(i.name), esc(i.status), esc(i.detail || "")]; })) +
          "<p class=\"muted small\">Outreach paused: " + (ig.platformControls.outreachPaused ? "yes" : "no") + "; jobs paused: " + (ig.platformControls.jobsPaused ? "yes" : "no") + ".</p>";
      } else if (currentTab === "billing") {
        var bl = await adminApi("/api/admin/payments?limit=200");
        content.innerHTML = '<div class="alert alert-info">Founding 100 seats: ' + bl.availability.confirmedPaid + ' / ' + bl.availability.capacity + ' verified, ' + bl.availability.remaining + ' remaining. Paid invoices: ' + bl.paidInvoices + '.</div>' +
          table(["Submitted", "Workspace", "Owner", "PayPal transaction ID", "Status", "Seat", "Access until"], bl.payments.map(function (p) { return [esc(fmt(p.createdAt)), esc(p.organizationName || "—"), esc(p.ownerEmail || "—"), esc(p.providerTransactionId), esc(p.status), p.seatNumber === null ? "—" : p.seatNumber, p.accessExpiresAt ? esc(fmt(p.accessExpiresAt)) : "—"]; }));
      } else if (currentTab === "settings") {
        var st = await adminApi("/api/admin/controls");
        var sctrl = st.controls;
        content.innerHTML = "<h3>Platform settings & controls</h3>" +
          '<ul class="list"><li>Outreach: <strong>' + (sctrl.outreachPaused ? "PAUSED" : "ACTIVE") + '</strong></li><li>Background jobs: <strong>' + (sctrl.jobsPaused ? "PAUSED" : "ACTIVE") + '</strong></li><li>Controls available: <strong>' + (sctrl.available ? "yes" : "no") + '</strong></li></ul>' +
          '<p class="muted small">Use the Controls tab to toggle outreach and background jobs. No secret values are displayed.</p>';
      }
    } catch (err) {
      if (err.status === 401) { message("Admin key was rejected. Check the key and try again.", "error"); }
      else { message(err.message || "Could not load admin data.", "error"); }
      content.innerHTML = '<p class="muted">Connect with the admin key to view platform data.</p>';
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    if (document.body.getAttribute("data-page") !== "admin") return;
    if (adminKey()) byId("admin-key").value = "";
    byId("admin-key-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var key = byId("admin-key").value.trim();
      if (!key) { message("Enter the admin key.", "error"); return; }
      sessionStorage.setItem(KEY_STORAGE, key);
      byId("admin-key").value = "";
      message("Connected.", "ok");
      loadTab();
    });
    byId("admin-disconnect").addEventListener("click", function () {
      sessionStorage.removeItem(KEY_STORAGE);
      byId("admin-content").innerHTML = '<p class="muted">Disconnected.</p>';
      message("Disconnected.", "");
    });
    var tabs = byId("admin-tabs").querySelectorAll("button");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener("click", function (ev) {
        currentTab = ev.currentTarget.getAttribute("data-tab");
        loadTab();
      });
    }
    if (adminKey()) loadTab();
  });
})();
`;
