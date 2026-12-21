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
          '<div class="metric"><small>Active sessions</small><strong>' + c.activeSessions + "</strong></div></div>" +
          '<div class="grid grid-2"><section class="panel"><h3>System health</h3><ul class="list">' +
          "<li>Database: <strong>" + esc(data.system.database) + "</strong></li><li>KV: <strong>" + esc(data.system.kv) + "</strong></li>" +
          "<li>Durable agent: <strong>" + esc(data.system.durableAgent) + "</strong></li><li>Schema: <strong>" + esc(data.system.schema) + "</strong>" + (data.system.missingTables.length ? " (" + esc(data.system.missingTables.join(", ")) + ")" : "") + "</li>" +
          "<li>Outreach pause: <strong>" + (data.controls.outreachPaused ? "paused" : "active") + "</strong></li><li>Background jobs: <strong>" + (data.controls.jobsPaused ? "paused" : "active") + "</strong></li></ul></section>" +
          '<section class="panel"><h3>Integrations (status only, no secrets)</h3><ul class="list">' +
          "<li>AI: " + esc(data.integrations.ai) + "</li><li>Email: " + esc(data.integrations.email) + "</li><li>Payments: " + esc(data.integrations.payments) + "</li><li>Durable agent: " + esc(data.integrations.durableAgent) + "</li></ul>" +
          "<p class=\"muted small\">Usage " + esc(data.usageThisMonth.month) + ": prospects " + data.usageThisMonth.prospects + ", drafts " + data.usageThisMonth.campaignDrafts + ", reports " + data.usageThisMonth.reports + ". Audit events: " + c.auditEvents + ".</p></section></div>";
      } else if (currentTab === "organizations") {
        var orgs = await adminApi("/api/admin/organizations?limit=100");
        content.innerHTML = "<h3>Organizations (usage for " + esc(orgs.month) + ")</h3>" + table(
          ["Organization", "Plan", "Owner", "Members", "Prospects", "Campaigns", "Usage (prospects / drafts / reports)"],
          orgs.organizations.map(function (o) {
            return ["<strong>" + esc(o.name) + '</strong><br><span class="muted small">' + esc(o.id) + "</span>", esc(o.plan), esc(o.ownerEmail || "—"), o.activeMembers, o.prospects, o.campaigns, o.usage.prospects + " / " + o.usage.campaignDrafts + " / " + o.usage.reports];
          })
        );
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
