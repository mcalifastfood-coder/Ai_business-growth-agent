export const APP_JS = String.raw`
(function () {
  "use strict";
  var page = document.body.getAttribute("data-page") || (document.querySelector("[data-page]") ? document.querySelector("[data-page]").getAttribute("data-page") : "") || "";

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
    var checkoutQuery = new URLSearchParams(window.location.search);
    if (checkoutQuery.has("checkout_id") || checkoutQuery.has("polar_return") || checkoutQuery.has("polar_cancel")) {
      window.history.replaceState(null, "", "/app#/billing");
      if (checkoutQuery.has("polar_cancel")) {
        state.billingMessage = { text: "Checkout was canceled. No charge was made.", kind: "warn" };
      } else {
        state.billingMessage = { text: "Payment submitted. Your seat and 365-day access activate automatically after Polar confirms the payment.", kind: "ok" };
      }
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

  var SF_COLORS = ["#3f7bff", "#8b5cf6", "#22c7c7", "#35d07f", "#ff8a3d"];
  var SF_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var SF_ICONS = {
    users: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><circle cx='9' cy='8' r='3.2'/><path d='M2.8 20c.6-3.4 3-5.2 6.2-5.2s5.6 1.8 6.2 5.2'/><path d='M16.3 5.2a3.1 3.1 0 0 1 0 6'/><path d='M17.8 14.7c2 .5 3.3 2.1 3.8 4.5'/></svg>",
    chat: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M4 5.5h16v11H10l-4.5 3.5v-3.5H4z'/></svg>",
    funnel: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M3.5 5h17l-6.5 7.5v5.5l-4 2v-7.5z'/></svg>",
    calendar: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><rect x='3.5' y='5' width='17' height='15.5' rx='2.5'/><path d='M3.5 9.5h17'/><path d='M8 3v4M16 3v4'/><path d='m9 14.5 2.2 2.2 4-4.2'/></svg>",
    chart: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M4 4v16h16'/><path d='M8 16v-5M12 16V8M16 16v-8M20 16V6'/></svg>",
    check: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><circle cx='12' cy='12' r='8.5'/><path d='m8.2 12.2 2.6 2.6 5-5.2'/></svg>",
    trophy: "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M8 4h8v5a4 4 0 0 1-8 0z'/><path d='M8 5.5H5.2v1.6A3.2 3.2 0 0 0 8.4 10.3'/><path d='M16 5.5h2.8v1.6a3.2 3.2 0 0 1-3.2 3.2'/><path d='M12 13v3.5'/><path d='M8.5 20.5h7M10 16.5h4v4h-4z'/></svg>"
  };

  function fmtNum(value) {
    return Number(value || 0).toLocaleString("en-US");
  }
  function shortDay(key) {
    var parts = String(key || "").split("-");
    if (parts.length !== 3) return String(key || "");
    return SF_MONTHS[Number(parts[1]) - 1] + " " + Number(parts[2]);
  }
  function deltaHtml(deltaPct) {
    if (deltaPct === null || deltaPct === undefined) return '<span class="sf-delta sf-up">&#8593; New</span>';
    if (deltaPct > 0) return '<span class="sf-delta sf-up">&#8593; ' + deltaPct + "%</span>";
    if (deltaPct < 0) return '<span class="sf-delta sf-down">&#8595; ' + Math.abs(deltaPct) + "%</span>";
    return '<span class="sf-delta sf-flat">0%</span>';
  }
  function sparklineSvg(values, color, width, height, idSuffix) {
    var w = width || 220;
    var h = height || 44;
    var pad = 4;
    var pts = values && values.length ? values.map(function (v) { return Number(v || 0); }) : [0];
    var max = Math.max.apply(null, pts);
    var min = Math.min.apply(null, pts);
    if (max === min) { max = max + 1; min = min > 0 ? min - 1 : 0; }
    var step = pts.length > 1 ? (w - pad * 2) / (pts.length - 1) : 0;
    var coords = pts.map(function (v, i) {
      var x = pts.length > 1 ? pad + i * step : w / 2;
      var y = h - pad - ((v - min) / (max - min)) * (h - pad * 2);
      return [x, y];
    });
    var line = coords.map(function (c) { return c[0].toFixed(1) + "," + c[1].toFixed(1); }).join(" ");
    var area = "M" + coords[0][0].toFixed(1) + "," + (h - 1) + " " + coords.map(function (c) { return "L" + c[0].toFixed(1) + "," + c[1].toFixed(1); }).join(" ") + " L" + coords[coords.length - 1][0].toFixed(1) + "," + (h - 1) + " Z";
    var gid = "sfsp" + idSuffix;
    return '<svg viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + color + '" stop-opacity="0.3"/><stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs><path d="' + area + '" fill="url(#' + gid + ')"/><polyline points="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function aggregateSeries(labels, values, gran) {
    if (gran === "daily" || !labels.length) return { labels: labels.slice(), values: values.slice() };
    var outLabels = [];
    var outValues = [];
    var i;
    if (gran === "weekly") {
      for (var end = labels.length; end > 0; end -= 7) {
        var start = Math.max(0, end - 7);
        outLabels.unshift(labels[end - 1]);
        outValues.unshift(values[end - 1]);
        if (start === 0) break;
      }
      return { labels: outLabels, values: outValues };
    }
    var buckets = [];
    for (i = 0; i < labels.length; i++) {
      var key = labels[i].slice(0, 7);
      if (buckets.length && buckets[buckets.length - 1].key === key) {
        buckets[buckets.length - 1].label = labels[i];
        buckets[buckets.length - 1].value = values[i];
      } else {
        buckets.push({ key: key, label: labels[i], value: values[i] });
      }
    }
    return { labels: buckets.map(function (b) { return b.label; }), values: buckets.map(function (b) { return b.value; }) };
  }
  function chartHtml(chart, gran) {
    var agg = aggregateSeries(chart.labels || [], chart.cumulativeProspects || [], gran);
    var labels = agg.labels;
    var values = agg.values;
    var W = 760, H = 250, left = 44, right = 66, top = 20, bottom = 30;
    var plotW = W - left - right;
    var plotH = H - top - bottom;
    var maxVal = Math.max.apply(null, values.concat([1]));
    var rawStep = maxVal / 4;
    var mag = Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, 1))));
    var step = Math.max(1, Math.ceil(rawStep / mag) * mag);
    var niceMax = step * 4;
    var n = values.length;
    var coords = values.map(function (v, i) {
      var x = left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
      var y = top + plotH - (v / niceMax) * plotH;
      return [x, y];
    });
    var grid = "";
    for (var t = 0; t <= 4; t++) {
      var gy = top + plotH - (t / 4) * plotH;
      grid += '<line x1="' + left + '" y1="' + gy.toFixed(1) + '" x2="' + (W - right) + '" y2="' + gy.toFixed(1) + '" stroke="#1a2438" stroke-width="1"/>';
      grid += '<text x="' + (left - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" fill="#7f8cac" font-size="11">' + fmtNum(t * step) + "</text>";
    }
    var linePath = "M" + coords[0][0].toFixed(1) + "," + coords[0][1].toFixed(1);
    for (var j = 1; j < coords.length; j++) {
      var prev = coords[j - 1], cur = coords[j];
      var midX = (prev[0] + cur[0]) / 2;
      linePath += " C" + midX.toFixed(1) + "," + prev[1].toFixed(1) + " " + midX.toFixed(1) + "," + cur[1].toFixed(1) + " " + cur[0].toFixed(1) + "," + cur[1].toFixed(1);
    }
    var areaPath = linePath + " L" + coords[n - 1][0].toFixed(1) + "," + (top + plotH) + " L" + coords[0][0].toFixed(1) + "," + (top + plotH) + " Z";
    var dots = "";
    if (n <= 31) {
      for (var d = 0; d < n; d++) dots += '<circle cx="' + coords[d][0].toFixed(1) + '" cy="' + coords[d][1].toFixed(1) + '" r="2.6" fill="#4f8cff"/>';
    }
    var last = coords[n - 1];
    var lastValue = values[n - 1];
    var badgeW = 70, badgeH = 22;
    var bx = Math.min(Math.max(last[0] - badgeW / 2, left), W - right - badgeW + 8);
    var by = Math.max(2, last[1] - badgeH - 12);
    var badge = '<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + badgeW + '" height="' + badgeH + '" rx="7" fill="#2f6bff"/><text x="' + (bx + badgeW / 2).toFixed(1) + '" y="' + (by + 15).toFixed(1) + '" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="700">' + fmtNum(lastValue) + "</text>";
    var highlight = '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="5" fill="#5b93ff" stroke="#0c1220" stroke-width="2"/>';
    var xLabels = "";
    var tickCount = Math.min(6, n);
    for (var k = 0; k < tickCount; k++) {
      var idx = tickCount === 1 ? 0 : Math.round((k * (n - 1)) / (tickCount - 1));
      var lx = coords[idx][0];
      var anchor = k === 0 && n > 1 ? "start" : k === tickCount - 1 && n > 1 ? "end" : "middle";
      xLabels += '<text x="' + lx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + anchor + '" fill="#7f8cac" font-size="11">' + esc(shortDay(labels[idx])) + "</text>";
    }
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Prospect growth over time"><defs><linearGradient id="sfChartFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3f7bff" stop-opacity="0.5"/><stop offset="100%" stop-color="#3f7bff" stop-opacity="0.02"/></linearGradient></defs>' + grid + '<path d="' + areaPath + '" fill="url(#sfChartFill)"/><path d="' + linePath + '" fill="none" stroke="#4f8cff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' + dots + highlight + badge + xLabels + "</svg>";
    var addedInPeriod = (chart.newProspects || []).reduce(function (a, b) { return a + Number(b || 0); }, 0);
    return svg + (addedInPeriod === 0 ? '<p class="sf-chart-empty">No prospects are recorded in this period. The chart fills as your workspace adds prospects.</p>' : "");
  }
  function donutHtml(sources) {
    var items = sources.items || [];
    var total = Number(sources.total || 0);
    var r = 54;
    var C = 2 * Math.PI * r;
    var offset = 0;
    var segs = items.map(function (item, i) {
      var len = total > 0 ? (item.count / total) * C : 0;
      var seg = '<circle cx="80" cy="80" r="' + r + '" fill="none" stroke="' + SF_COLORS[i % SF_COLORS.length] + '" stroke-width="22" stroke-dasharray="' + len.toFixed(2) + " " + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 80 80)"/>';
      offset += len;
      return seg;
    }).join("");
    var legend = items.length
      ? '<ul class="sf-legend">' + items.map(function (item, i) {
          return '<li><span class="sf-dot" style="background:' + SF_COLORS[i % SF_COLORS.length] + '"></span><span class="sf-legend-name">' + esc(item.name) + '</span><span class="sf-legend-pct">' + item.pct + "%</span></li>";
        }).join("") + "</ul>"
      : '<p class="muted small">No prospects yet. Sources will appear after your first prospect is added.</p>';
    return '<div class="sf-donut-wrap"><div class="sf-donut"><svg viewBox="0 0 160 160" role="img" aria-label="Top prospect sources"><circle cx="80" cy="80" r="' + r + '" fill="none" stroke="#182238" stroke-width="22"/>' + segs +
      '<text x="80" y="76" text-anchor="middle" fill="#f3f6ff" font-size="20" font-weight="800">' + fmtNum(total) + '</text><text x="80" y="94" text-anchor="middle" fill="#8592b2" font-size="10">prospects</text></svg></div>' + legend + "</div>";
  }
  function funnelHtml(funnel) {
    var steps = [
      { label: "Leads", value: funnel.leads, c1: "#4f8cff", c2: "#2b4fe0" },
      { label: "Qualified", value: funnel.qualified, c1: "#6f6cf8", c2: "#3b3fd8" },
      { label: "Approved drafts", value: funnel.approvedDrafts, c1: "#9b7bff", c2: "#5b3fe0" },
      { label: "Customers", value: funnel.customers, c1: "#27d3d3", c2: "#1387a8" }
    ];
    if (funnel.leads === 0) return '<p class="muted small" style="margin-top:14px">No prospects were added in this period. The funnel fills from real workspace activity.</p>';
    var rows = steps.map(function (step, i) {
      var widthPct = Math.max(30, Math.round((step.value / Math.max(funnel.leads, 1)) * 100));
      var prevValue = i === 0 ? step.value : steps[i - 1].value;
      var pct = i === 0 ? "100%" : (prevValue > 0 ? Math.round((step.value / prevValue) * 100) + "%" : "0%");
      return '<div class="sf-funnel-row"><div class="sf-funnel-track"><div class="sf-funnel-bar" style="width:' + widthPct + "%;background:linear-gradient(180deg," + step.c1 + "," + step.c2 + ')"></div></div>' +
        '<div class="sf-funnel-meta"><span class="sf-funnel-label">' + step.label + "</span><strong>" + fmtNum(step.value) + '</strong><span class="sf-funnel-pct">' + pct + "</span></div></div>";
    }).join("");
    return '<div class="sf-funnel">' + rows + '</div><p class="muted small" style="margin:10px 0 0">Each step counts records from the selected period that are currently in that stage.</p>';
  }
  function summaryHtml(rows) {
    var icons = ["users", "check", "chat", "chart"];
    var colors = ["#35d07f", "#22c7c7", "#8b5cf6", "#3f7bff"];
    var icoCls = ["sf-ico-green", "sf-ico-teal", "sf-ico-purple", "sf-ico-blue"];
    return '<div class="sf-summary">' + rows.map(function (row, i) {
      return '<div class="sf-sum-row"><span class="sf-ico ' + icoCls[i % 4] + '">' + SF_ICONS[icons[i % 4]] + '</span>' +
        '<div class="sf-sum-text"><div class="sf-sum-label">' + esc(row.label) + '</div><div class="sf-sum-value">' + fmtNum(row.value) + deltaHtml(row.deltaPct) + "</div></div>" +
        '<div class="sf-sum-spark">' + sparklineSvg(row.spark, colors[i % 4], 92, 38, "sum" + i) + "</div></div>";
    }).join("") + "</div>";
  }

  views.overview = async function (view) {
    var days = state.overviewDays || 30;
    var data = await api("/api/overview?days=" + encodeURIComponent(days));
    var d = data.dashboard;
    if (!d) { view.innerHTML = '<div class="alert alert-danger">Dashboard data is unavailable.</div>'; return; }
    var k = d.kpis;
    var cards = [
      { label: "Qualified Leads", kpi: k.qualifiedLeads, color: "#3f7bff", icon: "users", ico: "sf-ico-blue" },
      { label: "Conversations", kpi: k.conversations, color: "#8b5cf6", icon: "chat", ico: "sf-ico-purple" },
      { label: "Approved Drafts", kpi: k.approvedDrafts, color: "#22c7c7", icon: "check", ico: "sf-ico-teal" },
      { label: "Follow-ups Planned", kpi: k.followUps, color: "#35d07f", icon: "calendar", ico: "sf-ico-green" },
      { label: "Customers", kpi: k.customers, color: "#ff8a3d", icon: "trophy", ico: "sf-ico-orange" }
    ];
    var kpisHtml = cards.map(function (card, i) {
      return '<article class="sf-kpi"><div class="sf-kpi-top"><span class="sf-ico ' + card.ico + '">' + SF_ICONS[card.icon] + '</span><span class="sf-kpi-label">' + card.label + "</span></div>" +
        '<div class="sf-kpi-value">' + fmtNum(card.kpi.value) + "</div>" +
        '<div class="sf-kpi-delta">' + deltaHtml(card.kpi.deltaPct) + '<span class="sf-kpi-compare">vs previous period</span></div>' +
        '<div class="sf-spark">' + sparklineSvg(card.kpi.spark, card.color, 220, 46, "kpi" + i) + "</div></article>";
    }).join("");
    var options = [[7, "Last 7 days"], [14, "Last 14 days"], [30, "Last 30 days"], [90, "Last 90 days"]].map(function (opt) {
      return '<option value="' + opt[0] + '"' + (opt[0] === d.period.days ? " selected" : "") + ">" + opt[1] + "</option>";
    }).join("");
    var recs = data.recommendations.length
      ? '<ul class="list">' + data.recommendations.map(function (r) { return '<li><span class="badge badge-warn">' + esc(r.priority) + "</span> <strong>" + esc(r.subject) + "</strong><br>" + esc(r.reason) + '<br><span class="muted small">' + esc(r.suggestedAction) + "</span></li>"; }).join("") + "</ul>"
      : '<p class="muted">No recommendations right now. Add prospects and follow-up tasks to get suggestions.</p>';
    var activity = data.recentActivity.length
      ? '<ul class="timeline">' + data.recentActivity.map(function (a) { return "<li><strong>" + esc(a.type) + "</strong> &middot; " + esc(a.detail) + '<br><span class="muted small">' + esc(fmtDate(a.createdAt)) + "</span></li>"; }).join("") + "</ul>"
      : '<p class="muted">No activity yet. Add your first prospect to get started.</p>';
    view.innerHTML =
      '<div class="sf-head"><div><h1>Growth Overview</h1><p class="muted small">' + esc(state.me.organization.name) + " &middot; " + esc(shortDay(d.period.firstDay)) + " – " + esc(shortDay(d.period.lastDay)) + "</p></div>" +
      '<div class="sf-head-controls"><label class="sf-pill" title="Reporting period">' + SF_ICONS.calendar + '<select id="ov-days" aria-label="Reporting period">' + options + "</select></label>" +
      '<a class="sf-pill" href="#/prospects" title="Open lead filters">' + SF_ICONS.funnel + "<span>Filter</span></a></div></div>" +
      (data.automationPaused ? '<div class="alert alert-warn">Automation is paused. Campaign actions and follow-ups are blocked until it resumes.</div>' : "") +
      '<div class="sf-kpis">' + kpisHtml + "</div>" +
      '<section class="sf-card"><div class="sf-card-head"><h2>Prospect Growth Over Time</h2><div class="sf-seg" role="tablist" aria-label="Chart granularity"><button type="button" data-gran="daily" class="active">Daily</button><button type="button" data-gran="weekly">Weekly</button><button type="button" data-gran="monthly">Monthly</button></div></div>' +
      '<div class="sf-chart" id="ov-chart">' + chartHtml(d.chart, "daily") + "</div></section>" +
      '<div class="sf-grid-3">' +
      '<section class="sf-card"><h2>Top Prospect Sources</h2>' + donutHtml(d.sources) + "</section>" +
      '<section class="sf-card"><h2>Conversion Funnel</h2>' + funnelHtml(d.funnel) + "</section>" +
      '<section class="sf-card"><h2>Performance Summary</h2>' + summaryHtml(d.summary) + "</section>" +
      "</div>" +
      '<div class="sf-grid-2">' +
      '<section class="sf-card"><h2 class="sf-panel-title">Recommendations for human review</h2>' + recs + "</section>" +
      '<section class="sf-card"><h2 class="sf-panel-title">Recent activity</h2>' + activity + "</section>" +
      "</div>" +
      '<p class="muted small" style="margin:4px 2px 0">' + esc(d.note) + "</p>";
    bindOptional("ov-days", "change", function () { state.overviewDays = Number(byId("ov-days").value) || 30; renderRoute(); });
    on(view, "[data-gran]", "click", function (ev) {
      var btn = ev.currentTarget;
      var buttons = view.querySelectorAll("[data-gran]");
      for (var i = 0; i < buttons.length; i++) buttons[i].classList.toggle("active", buttons[i] === btn);
      var box = byId("ov-chart");
      if (box) box.innerHTML = chartHtml(d.chart, btn.getAttribute("data-gran"));
    });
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
      '<details style="margin-bottom:14px"><summary>Autonomous real prospect discovery &amp; enrichment</summary>' +
      '<form id="discovery-form" class="inline-form" style="margin-top:10px">' +
      '<div class="field"><label for="d-country">Country</label><select id="d-country"><option value="US">United States</option><option value="GB">United Kingdom</option><option value="CA">Canada</option><option value="AU">Australia</option></select></div>' +
      '<div class="field" style="max-width:120px"><label for="d-limit">Limit</label><input id="d-limit" type="number" min="1" max="10" value="5"></div>' +
      '<button class="btn" type="submit">Run discovery now</button></form>' +
      '<p class="muted small">Runs daily automatically. Uses public business sources (Wikidata, GLEIF, DNS MX) and enriches decision-makers and MX-verified published emails from each company website. Imported records stay review-only (contact not permitted) until a human confirms permission.</p>' +
      '<div id="discovery-msg"></div></details>' +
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
      '<details style="margin-bottom:16px"><summary>Import pipeline CSV (review-only)</summary>' +
      '<form id="import-csv" class="form-grid" style="margin-top:12px">' +
      '<div class="field"><label for="ic-basis">Lawful basis for this import *</label><input id="ic-basis" required maxlength="300" placeholder="Legitimate interest / consent / contract"></div>' +
      '<div class="field"><label for="ic-csv">Pipeline CSV content *</label><textarea id="ic-csv" style="min-height:200px" placeholder="company_name,website,first_name,last_name,job_title,verified_email,intent_signal,qualification_score,icebreaker"></textarea><span class="hint">Paste the contents of pipeline/out/leads_*.csv. Imported records are review-only (contact not permitted). Verify and approve before any outreach.</span></div>' +
      '<div><button class="btn" type="submit">Import CSV</button></div></form></details>' +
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
    var csvForm = byId("import-csv");
    if (csvForm) csvForm.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      try {
        var result = await api("/api/leads/import-csv", { method: "POST", body: { lawfulBasis: byId("ic-basis").value, csv: byId("ic-csv").value } });
        renderRoute();
        showMessage("prospect-msg", "Imported " + result.imported + " of " + result.total + ". Skipped duplicates: " + result.skippedDuplicates + ". Skipped suppressed: " + result.skippedSuppressed + ".", "ok");
      } catch (err) { showMessage("prospect-msg", err.message, "error"); }
    });
    bindOptional("discovery-form", "submit", async function (ev) {
      ev.preventDefault();
      showMessage("discovery-msg", "Running real source-backed discovery and website enrichment...", "warn");
      try {
        var result = await api("/api/agents/prospect-discovery", { method: "POST", body: { country: byId("d-country").value, limit: Number(byId("d-limit").value) || 5, import: true } });
        renderRoute();
        showMessage("discovery-msg", "Fetched " + result.fetchedCount + ", qualified " + result.acceptedCount + ", imported " + result.importedCount + ", rejected " + result.rejectedCount + ". Enrichment and source evidence are stored on each discovered record.", "ok");
      } catch (err) { showMessage("discovery-msg", err.message, "error"); }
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
      '<div class="page-head"><div><h1>Campaigns</h1><p>Human-approved outreach workspace. Campaigns are never sent without approval, and sending stays gated until an operator enables it.</p></div></div>' +
      '<section class="panel" style="margin-bottom:16px;border-color:#3f7bff"><h3>Training Mode (5 prospects)</h3>' +
      '<p class="muted small">Runs the pipeline on up to 5 real prospects: discovery, verification, qualification, and email generation. When Auto-Send is enabled, verified (valid) prospects are approved and sent automatically; unverified prospects stay as drafts. Requires real (non-example) prospect data.</p>' +
      '<div class="row" style="margin-top:8px"><button class="btn" id="run-training-btn" type="button">Run Training Mode (5 prospects)</button></div>' +
      '<div id="training-result" style="margin-top:8px"></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn btn-secondary" id="approve-auto-send-btn" type="button">Approve All &amp; Enable Auto-Send</button></div>' +
      '<p class="muted small">Auto-send only activates after you press Approve All. Requires completed training. Honors the 100/day limit, stops on reply/unsubscribe/bounce, and never emails unverified or blocked addresses.</p></section>' +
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
    bindOptional("run-training-btn", "click", async function () {
      var btn = byId("run-training-btn");
      btn.disabled = true;
      var out = byId("training-result");
      out.innerHTML = '<p class="muted">Running training mode…</p>';
      try {
        var r = await api("/api/training/run", { method: "POST", body: { limit: 5 } });
        var html = '<div class="alert alert-ok">Processed ' + r.processed + ' prospect(s), generated ' + r.generated + ' draft email(s). ' + (r.errors && r.errors.length ? 'Errors: ' + esc(r.errors.join('; ')) : 'No errors.') + '</div>';
        if (r.autoSend) {
          var ss = r.autoSend.sendSummary || {};
          html += '<div class="alert alert-ok" style="margin-top:6px">Auto-send (valid only): enqueued ' + (r.autoSend.enqueued || 0) + ', sent ' + (ss.sent || 0) + ', remaining today ' + (ss.remainingToday || 0) + '.</div>';
        } else {
          html += '<p class="muted small" style="margin-top:6px">Auto-send off: drafts only, no email sent. Press "Approve All &amp; Enable Auto-Send" to enable.</p>';
        }
        if (r.samples && r.samples.length) {
          html += '<details style="margin-top:8px"><summary>Sample generated emails</summary>';
          for (var i = 0; i < r.samples.length; i++) {
            var s = r.samples[i];
            html += '<div class="panel" style="margin-top:8px"><strong>' + esc(s.company) + '</strong> &middot; ' + esc(s.email) + ' &middot; verification: ' + esc(s.verificationStatus) + '</div>';
            html += '<div class="code-box" style="margin-top:4px"><strong>' + esc(s.subject) + '</strong>\n\n' + esc(s.body) + '</div>';
          }
          html += '</details>';
        }
        out.innerHTML = html;
      } catch (err) {
        out.innerHTML = '<div class="alert alert-danger">' + esc(err.message) + '</div>';
      } finally {
        btn.disabled = false;
      }
    });
    bindOptional("approve-auto-send-btn", "click", async function () {
      var btn = byId("approve-auto-send-btn");
      btn.disabled = true;
      try {
        var r = await api("/api/outreach/approve-auto-send", { method: "POST", body: {} });
        showMessage("campaign-msg", "Auto-send enabled at " + esc(r.approvedAt) + ".", "ok");
      } catch (err) {
        showMessage("campaign-msg", err.message, "error");
      } finally {
        btn.disabled = false;
      }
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
    if (c.status === "approved") actions = '<button class="btn" id="send-campaign" type="button">Send approved campaign</button><button class="btn btn-secondary" id="pause-campaign" type="button">Pause</button>';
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
      '<div class="alert alert-warn"><strong>Human approval is required.</strong> Use “Send approved campaign” to deliver only to contacts with explicit permission and no suppression. Sending is disabled unless the operator has enabled Resend outreach (and while a test allowlist is set, only allowlisted controlled inboxes receive mail). The global ceiling is 100 emails/day.</div>' +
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
      try { await api("/api/campaigns/" + encodeURIComponent(id) + "/approve", { method: "POST", body: { confirm: true } }); renderRoute(); showMessage("campaign-detail-msg", "Campaign approved. No messages were sent yet. Use Send approved campaign when you are ready.", "ok"); }
      catch (err) { renderRoute(); showMessage("campaign-detail-msg", err.message, "error"); }
    });
    bindOptional("send-campaign", "click", async function () {
      if (!window.confirm("Send this approved campaign to its eligible recipients? The global limit is 100 emails/day.")) return;
      try {
        var sent = await api("/api/campaigns/" + encodeURIComponent(id) + "/send", { method: "POST", body: {} });
        renderRoute();
        showMessage("campaign-detail-msg", "Enqueued " + sent.enqueued + ". Sent now: " + ((sent.sendSummary && sent.sendSummary.sent) || 0) + ". Held by test allowlist: " + sent.heldByMode + ". Enrolled in follow-ups: " + sent.enrolledInFollowUps + ".", "ok");
      } catch (err) { showMessage("campaign-detail-msg", err.message, "error"); }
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
    var [followData, tasksData, leadsData, seqData] = await Promise.all([api("/api/follow-ups"), api("/api/tasks"), api("/api/leads?limit=100"), api("/api/sequences")]);
    var seqRows = (seqData.items || []).length
      ? '<div class="table-wrap"><table><thead><tr><th>Prospect</th><th>Campaign</th><th>Step</th><th>Status</th><th>Next run</th></tr></thead><tbody>' +
        seqData.items.map(function (s) { return "<tr><td><strong>" + esc(s.company || "") + "</strong><br><span class=\"muted small\">" + esc(s.email || "") + "</span></td><td>" + esc(s.campaignName || "—") + "</td><td>" + esc(s.step) + "/2</td><td>" + statusBadge(s.status) + (s.stoppedReason ? '<br><span class="muted small">' + esc(s.stoppedReason) + "</span>" : "") + "</td><td>" + esc(fmtDate(s.nextRunAt)) + "</td></tr>"; }).join("") + "</tbody></table></div>"
      : '<p class="muted">No autonomous follow-up sequences yet. Sending an approved campaign enrolls its recipients.</p>';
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
      '<section class="panel" style="margin-bottom:16px"><h3>Autonomous follow-up sequences</h3><p class="muted small">Two deterministic follow-ups (72 hours and 7 days after the initial sent message) run automatically on the scheduler. Any reply, opt-out, bounce, complaint or suppression stops the sequence.</p><div class="row" style="margin-bottom:10px"><button class="btn btn-secondary btn-small" id="process-sequences" type="button">Process due follow-ups now</button></div>' + seqRows + "</section>" +
      '<section class="panel" style="margin-bottom:16px"><h3>Follow-up queue</h3>' + queue + "</section>" +
      '<section class="panel" style="margin-bottom:16px"><h3>Create a task</h3><form id="task-form" class="form-grid">' +
      '<div class="grid grid-2"><div class="field"><label for="t-title">Title *</label><input id="t-title" required maxlength="200"></div>' +
      '<div class="field"><label for="t-lead">Prospect</label><select id="t-lead"><option value="">No prospect</option>' + options + "</select></div>" +
      '<div class="field"><label for="t-due">Due (UTC) *</label><input id="t-due" type="datetime-local" required></div>' +
      '<div class="field"><label for="t-priority">Priority</label><select id="t-priority"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select></div></div>' +
      '<div><button class="btn" type="submit">Create task</button></div></form></section>' +
      "<h3>All tasks</h3>" + taskRows;
    bindOptional("process-sequences", "click", async function () {
      try {
        var result = await api("/api/sequences/process", { method: "POST", body: {} });
        renderRoute();
        showMessage("tasks-msg", "Sequences processed: " + result.sequences.queued + " queued. Sent now: " + result.sending.sent + ".", "ok");
      } catch (err) { showMessage("tasks-msg", err.message, "error"); }
    });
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

  views.agents = async function (view) {
    var results = await Promise.all([api("/api/ai/workflows"), api("/api/ai/manager/commands")]);
    var data = results[0];
    var managerList = (results[1] && results[1].commands) || [];
    var ai = data.ai || {};
    var list = data.workflows || [];
    var banner = ai.configured
      ? '<div class="alert alert-ok">Workers AI is connected (' + esc(ai.model) + '). The General Manager receives your command, assigns all six specialist agents (market analysis, prospect discovery, data extraction, growth strategy, campaign copy, follow-up planning), then collects their results here. Results are advisory; no message is sent. Current plan: ' + esc(data.plan.key) + ' (' + esc(data.plan.source) + ').</div>'
      : '<div class="alert alert-warn">The Workers AI binding is not available on this deployment yet. Agent runs need the AI binding to be deployed by the owner.</div>';
    var managerRows = managerList.length ? '<div class="table-wrap"><table><thead><tr><th>Created</th><th>Command</th><th>Status</th><th>Agents</th><th></th></tr></thead><tbody>' + managerList.map(function (m) {
      return '<tr><td>' + esc(fmtDate(m.createdAt)) + '</td><td>' + esc(m.command) + '</td><td>' + statusBadge(m.status) + '</td><td>' + m.agentsCompleted + ' / ' + m.agentsTotal + '</td><td><button class="btn btn-secondary btn-small" type="button" data-gm-open="' + esc(m.id) + '">Open</button></td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="muted">No General Manager commands yet.</p>';
    var rows = list.length ? '<div class="table-wrap"><table><thead><tr><th>Created</th><th>Goal</th><th>Status</th><th>Progress</th><th></th></tr></thead><tbody>' + list.map(function (w) {
      return '<tr><td>' + esc(fmtDate(w.createdAt)) + '</td><td>' + esc(w.goal) + '</td><td>' + statusBadge(w.status) + '</td><td>' + w.completedSteps + ' / ' + w.totalSteps + '</td><td><button class="btn btn-secondary btn-small" type="button" data-ai-open="' + esc(w.id) + '">Open</button></td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="muted">No workflows yet.</p>';
    view.innerHTML = '<div class="page-head"><div><h1>General Manager and AI Agents</h1><p>The General Manager leads six specialized agents on Cloudflare Workers AI. Commands are tracked from planning to results; no message is sent.</p></div></div>' + banner +
      '<div id="ai-msg"></div>' +
      '<section class="panel" style="margin-bottom:16px"><h3>Send a command to the General Manager</h3><form id="gm-command-form"><div class="field"><label for="gm-command">Command</label><textarea id="gm-command" maxlength="1000" required placeholder="Example: Research dental clinics in Australia, prepare a review-only campaign, and tell me what to review first."></textarea><span class="hint">5 to 1000 characters. The General Manager plans the command and assigns the six agents. It consumes 7 AI runs from your monthly plan (1 manager plan + 6 agent steps). You can pause, resume, or cancel commands at any time.</span></div><button class="btn" type="submit"' + (ai.configured ? '' : ' disabled') + '>Send command</button></form></section>' +
      '<section class="panel"><h3>General Manager commands</h3>' + managerRows + '</section>' +
      '<section id="gm-detail" style="margin-top:16px"></section>' +
      '<section class="panel" style="margin-top:16px"><h3>Direct growth workflow</h3><form id="ai-workflow-form"><div class="field"><label for="ai-goal">Business goal</label><textarea id="ai-goal" maxlength="1000" required placeholder="Example: Find B2B dental clinics in Australia that need a new patient-booking offer and draft a first campaign."></textarea><span class="hint">5 to 1000 characters. Runs the six agents directly without a General Manager plan. It consumes 6 AI runs from your monthly plan.</span></div><button class="btn btn-secondary" type="submit"' + (ai.configured ? '' : ' disabled') + '>Run AI workflow</button></form></section>' +
      '<div class="grid grid-2" style="margin:16px 0">' +
      '<section class="panel"><h3>Data extraction preview</h3><p class="muted small">Paste notes from a lawful source. The extraction agent structures records; the server validates each field. Nothing is saved to Leads until you confirm an import with a lawful basis and contact permission.</p><form id="ai-extract-form"><div class="field"><label for="ai-raw">Source text</label><textarea id="ai-raw" maxlength="8000" required placeholder="Paste company notes, directory text, or a lawful research excerpt..."></textarea></div><div class="field"><label for="ai-source">Default source name</label><input id="ai-source" maxlength="200" placeholder="Example: Public business directory"></div><div class="field"><label for="ai-source-url">Source URL</label><input id="ai-source-url" type="url" placeholder="https://..."></div><div class="field"><label for="ai-lawful">Lawful basis (needed to import usable records)</label><input id="ai-lawful" maxlength="300" placeholder="Example: Publicly published business contact information"></div><button class="btn btn-secondary" type="submit"' + (ai.configured ? '' : ' disabled') + '>Extract and validate</button></form><div id="ai-extract-result" style="margin-top:10px"></div></section>' +
      '<section class="panel"><h3>Recent commands and workflows</h3><p class="muted small">Every command and workflow is saved in D1. Open a row to see each agent result, or pause, resume, and cancel running work.</p></section></div>' +
      '<section class="panel"><h3>Workflow history</h3>' + rows + '</section>' +
      '<section id="ai-detail" style="margin-top:16px"></section>';
    var lastExtract = null;
    async function loadDetail(workflowId) {
      var box = byId("ai-detail");
      if (!box) return;
      box.innerHTML = '<p class="muted">Loading workflow…</p>';
      try {
        var detail = await api("/api/ai/workflows/" + encodeURIComponent(workflowId));
        var wf = detail.workflow;
        var controls = '';
        if (ai.configured && (wf.status === "failed" || wf.status === "queued" || wf.status === "running" || wf.status === "paused")) controls += '<button class="btn btn-secondary btn-small" type="button" id="ai-resume-btn" data-ai-resume="' + esc(wf.id) + '">Resume workflow</button> ';
        if (wf.status === "queued" || wf.status === "running") controls += '<button class="btn btn-secondary btn-small" type="button" id="ai-pause-btn" data-ai-pause="' + esc(wf.id) + '">Pause</button> ';
        if (wf.status === "queued" || wf.status === "running" || wf.status === "failed" || wf.status === "paused") controls += '<button class="btn btn-secondary btn-small" type="button" id="ai-cancel-btn" data-ai-cancel="' + esc(wf.id) + '">Cancel</button>';
        box.innerHTML = '<section class="panel"><div class="row-between"><h3>' + esc(wf.goal) + '</h3><div>' + statusBadge(wf.status) + ' ' + controls + '</div></div><p class="muted small">Workflow ' + esc(wf.id) + ' &middot; created ' + esc(fmtDate(wf.createdAt)) + ' &middot; ' + wf.currentStep + ' / ' + wf.totalSteps + ' steps' + (wf.errorCode ? ' &middot; error: ' + esc(wf.errorCode) : '') + '</p>' +
          detail.steps.map(function (s) {
            var out = s.output ? '<pre class="code-box" style="white-space:pre-wrap;max-height:280px;overflow:auto;margin-top:8px">' + esc(JSON.stringify(s.output, null, 2)) + '</pre>' : '';
            return '<div class="panel" style="margin-top:10px"><div class="row-between"><strong>' + esc((s.stepIndex + 1) + '. ' + s.title) + '</strong>' + statusBadge(s.status) + '</div>' + (s.errorCode ? '<p class="muted small">Error code: ' + esc(s.errorCode) + '</p>' : '') + out + '</div>';
          }).join('') + '</section>';
        var resumeBtn = byId("ai-resume-btn");
        if (resumeBtn) resumeBtn.addEventListener("click", async function () {
          try {
            resumeBtn.disabled = true;
            var res = await api("/api/ai/workflows/" + encodeURIComponent(workflowId) + "/resume", { method: "POST", body: {} });
            state.aiMessage = { text: "Workflow resumed (" + res.execution + ").", kind: "ok" };
            state.lastAiWorkflow = workflowId;
            await views.agents(view);
          } catch (err) { showMessage("ai-msg", err.message, "error"); resumeBtn.disabled = false; }
        });
        var pauseBtn = byId("ai-pause-btn");
        if (pauseBtn) pauseBtn.addEventListener("click", async function () {
          try {
            pauseBtn.disabled = true;
            await api("/api/ai/workflows/" + encodeURIComponent(workflowId) + "/pause", { method: "POST", body: {} });
            state.aiMessage = { text: "Workflow paused.", kind: "ok" };
            state.lastAiWorkflow = workflowId;
            await views.agents(view);
          } catch (err) { showMessage("ai-msg", err.message, "error"); pauseBtn.disabled = false; }
        });
        var cancelBtn = byId("ai-cancel-btn");
        if (cancelBtn) cancelBtn.addEventListener("click", async function () {
          try {
            cancelBtn.disabled = true;
            await api("/api/ai/workflows/" + encodeURIComponent(workflowId) + "/cancel", { method: "POST", body: {} });
            state.aiMessage = { text: "Workflow cancelled. It cannot be resumed.", kind: "ok" };
            state.lastAiWorkflow = workflowId;
            await views.agents(view);
          } catch (err) { showMessage("ai-msg", err.message, "error"); cancelBtn.disabled = false; }
        });
      } catch (err) { box.innerHTML = '<div class="alert alert-danger">' + esc(err.message) + '</div>'; }
    }
    async function loadManagerDetail(managerId) {
      var box = byId("gm-detail");
      if (!box) return;
      box.innerHTML = '<p class="muted">Loading General Manager command…</p>';
      try {
        var detail = await api("/api/ai/manager/commands/" + encodeURIComponent(managerId));
        var m = detail.manager || {};
        var wf2 = detail.workflow || {};
        var controls = '';
        if (m.status === "queued" || m.status === "running") controls += '<button class="btn btn-secondary btn-small" type="button" id="gm-pause-btn">Pause</button> ';
        if (ai.configured && (m.status === "paused" || m.status === "failed")) controls += '<button class="btn btn-secondary btn-small" type="button" id="gm-resume-btn">Resume</button> ';
        if (m.status !== "completed" && m.status !== "cancelled") controls += '<button class="btn btn-secondary btn-small" type="button" id="gm-cancel-btn">Cancel</button>';
        var plan = m.plan || {};
        var planHtml = plan.command_summary ? '<div class="panel" style="margin-top:10px"><strong>Plan</strong><p>' + esc(plan.command_summary) + '</p>' + (plan.assignments || []).map(function (a) { return '<p class="muted small"><strong>' + esc(a.agent_key) + ':</strong> ' + esc(a.instruction) + '</p>'; }).join('') + '</div>' : '';
        var stepsHtml = (detail.steps || []).map(function (s) {
          var out = s.output ? '<pre class="code-box" style="white-space:pre-wrap;max-height:240px;overflow:auto;margin-top:8px">' + esc(JSON.stringify(s.output, null, 2)) + '</pre>' : '';
          return '<div class="panel" style="margin-top:10px"><div class="row-between"><strong>' + esc((s.stepIndex + 1) + '. ' + s.title) + '</strong>' + statusBadge(s.status) + '</div>' + out + '</div>';
        }).join('');
        box.innerHTML = '<section class="panel"><div class="row-between"><h3>General Manager: ' + esc(m.command || '') + '</h3><div>' + statusBadge(m.status) + ' ' + controls + '</div></div><p class="muted small">Command ' + esc(m.id) + ' &middot; created ' + esc(fmtDate(m.createdAt)) + (m.completedAt ? ' &middot; completed ' + esc(fmtDate(m.completedAt)) : '') + (m.errorCode ? ' &middot; error: ' + esc(m.errorCode) : '') + (wf2.totalSteps ? ' &middot; agents ' + (wf2.currentStep || 0) + ' / ' + wf2.totalSteps : '') + '</p>' + planHtml + stepsHtml + '</section>';
        async function managerAction(action) {
          try {
            var res = await api("/api/ai/manager/commands/" + encodeURIComponent(managerId) + "/" + action, { method: "POST", body: {} });
            state.aiMessage = { text: "Command " + action + "d.", kind: "ok" };
            state.lastAiManager = managerId;
            await views.agents(view);
          } catch (err) { showMessage("ai-msg", err.message, "error"); }
        }
        var gmPause = byId("gm-pause-btn");
        if (gmPause) gmPause.addEventListener("click", function () { managerAction("pause"); });
        var gmResume = byId("gm-resume-btn");
        if (gmResume) gmResume.addEventListener("click", function () { managerAction("resume"); });
        var gmCancel = byId("gm-cancel-btn");
        if (gmCancel) gmCancel.addEventListener("click", function () { managerAction("cancel"); });
      } catch (err) { box.innerHTML = '<div class="alert alert-danger">' + esc(err.message) + '</div>'; }
    }
    var openButtons = view.querySelectorAll("[data-ai-open]");
    for (var i = 0; i < openButtons.length; i++) openButtons[i].addEventListener("click", function (ev) { loadDetail(ev.currentTarget.getAttribute("data-ai-open")); });
    var gmOpenButtons = view.querySelectorAll("[data-gm-open]");
    for (var j = 0; j < gmOpenButtons.length; j++) gmOpenButtons[j].addEventListener("click", function (ev) { loadManagerDetail(ev.currentTarget.getAttribute("data-gm-open")); });
    byId("gm-command-form").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var button = ev.currentTarget.querySelector("button[type=submit]");
      button.disabled = true;
      showMessage("ai-msg", "The General Manager is planning the command and assigning the six agents. This can take up to a minute.", "warn");
      try {
        var res = await api("/api/ai/manager/commands", { method: "POST", body: { command: byId("gm-command").value } });
        state.aiMessage = { text: res.execution === "durable_agent" ? "Command queued on the durable General Manager workflow." : (res.manager.status === "completed" ? "General Manager completed the command with six agent results." : "Command finished with status: " + res.manager.status + (res.manager.errorCode ? " (" + res.manager.errorCode + ")" : "")), kind: "ok" };
        state.lastAiManager = res.manager.id;
        await views.agents(view);
      } catch (err) { showMessage("ai-msg", err.message, "error"); button.disabled = false; }
    });
    byId("ai-workflow-form").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var button = ev.currentTarget.querySelector("button[type=submit]");
      button.disabled = true;
      showMessage("ai-msg", "Running the six-agent workflow. This can take up to a minute on Workers AI.", "warn");
      try {
        var res = await api("/api/ai/workflows", { method: "POST", body: { goal: byId("ai-goal").value } });
        state.aiMessage = { text: res.execution === "durable_agent" ? "Workflow queued on the durable agent (" + res.workflow.status + ")." : "Workflow finished (" + res.workflow.status + ", " + res.execution + ").", kind: "ok" };
        state.lastAiWorkflow = res.workflow.id;
        await views.agents(view);
      } catch (err) { showMessage("ai-msg", err.message, "error"); button.disabled = false; }
    });
    byId("ai-extract-form").addEventListener("submit", async function (ev) {
      ev.preventDefault();
      var out = byId("ai-extract-result");
      out.innerHTML = '<p class="muted">Extracting…</p>';
      try {
        lastExtract = await api("/api/ai/extract", { method: "POST", body: { rawText: byId("ai-raw").value, source: byId("ai-source").value, sourceUrl: byId("ai-source-url").value } });
        var usable = lastExtract.records || [];
        var html = '<div class="alert alert-ok">Usable records: ' + usable.length + ' &middot; Invalid or incomplete: ' + ((lastExtract.invalid || []).length) + ' &middot; Estimated tokens: ' + lastExtract.usage.estimatedTokens + ' (' + esc(lastExtract.usage.model) + ')</div>';
        if (usable.length) {
          html += '<div class="table-wrap"><table><thead><tr><th>Company</th><th>Contact</th><th>Email</th><th>Source</th></tr></thead><tbody>' + usable.map(function (r) { return '<tr><td>' + esc(r.company) + '</td><td>' + esc(r.contactName) + '</td><td>' + esc(r.email) + '</td><td>' + esc(r.source) + '</td></tr>'; }).join('') + '</tbody></table></div>';
          html += '<button class="btn btn-small" type="button" id="ai-import-btn" style="margin-top:10px">Import usable records to Leads</button>';
        }
        if ((lastExtract.invalid || []).length) {
          html += '<p class="muted small" style="margin-top:8px">Rejected: ' + (lastExtract.invalid || []).map(function (r) { return esc((r.company || 'record') + ' — ' + r.reason); }).join('; ') + '</p>';
        }
        out.innerHTML = html;
        var importBtn = byId("ai-import-btn");
        if (importBtn) importBtn.addEventListener("click", async function () {
          var lawfulBasis = byId("ai-lawful").value.trim();
          if (!lawfulBasis) { out.insertAdjacentHTML("beforeend", '<div class="alert alert-warn" style="margin-top:8px">Enter a lawful basis before importing.</div>'); return; }
          importBtn.disabled = true;
          var records = usable.map(function (r) { return { company: r.company, contactEmail: r.email, source: r.source, sourceUrl: r.sourceUrl, contactPermitted: false }; });
          try {
            var imported = await api("/api/leads/import", { method: "POST", body: { lawfulBasis: lawfulBasis, records: records } });
            out.insertAdjacentHTML("beforeend", '<div class="alert alert-ok" style="margin-top:8px">Imported ' + imported.imported + ' record(s); skipped duplicates ' + imported.skippedDuplicates + ', suppressed ' + imported.skippedSuppressed + '. Contact permission is stored as not granted until you review each prospect.</div>');
            lastExtract.records = [];
          } catch (err) { out.insertAdjacentHTML("beforeend", '<div class="alert alert-danger" style="margin-top:8px">' + esc(err.message) + '</div>'); importBtn.disabled = false; }
        });
      } catch (err) { out.innerHTML = '<div class="alert alert-danger">' + esc(err.message) + '</div>'; }
    });
    if (state.aiMessage) { showMessage("ai-msg", state.aiMessage.text, state.aiMessage.kind); state.aiMessage = null; }
    if (state.lastAiManager) { var wantedManager = state.lastAiManager; state.lastAiManager = null; loadManagerDetail(wantedManager); }
    if (state.lastAiWorkflow) { var wanted = state.lastAiWorkflow; state.lastAiWorkflow = null; loadDetail(wanted); }
  };

  views.integrations = async function (view) {
    var data = await api("/api/integrations");
    var ctrl = null;
    try { ctrl = await api("/api/outreach/controls"); } catch (e) { ctrl = null; }
    var switchPanel = '';
    if (ctrl) {
      switchPanel = '<section class="panel" style="margin-bottom:16px;border-color:#3f7bff"><h3>Autonomous Outreach Switch</h3>' +
        '<div class="grid grid-2" style="margin-top:8px">' +
        '<div><label class="check"><input type="checkbox" id="tm-toggle" ' + (ctrl.trainingMode ? 'checked' : '') + '> Training Mode: ' + (ctrl.trainingMode ? 'ON' : 'OFF') + '</label></div>' +
        '<div><label class="check"><input type="checkbox" id="as-toggle" ' + (ctrl.autoSend ? 'checked' : '') + '> Auto-Send: ' + (ctrl.autoSend ? 'ON' : 'OFF') + '</label></div>' +
        '<div class="field"><label for="dl-input">Daily Limit</label><input id="dl-input" type="number" min="1" max="1000" value="' + esc(String(ctrl.dailyLimit)) + '"></div>' +
        '<div><button class="btn btn-danger" id="panic-btn" type="button">Panic Button: Stop All Sending</button></div>' +
        '</div>' +
        '<div class="row" style="margin-top:8px"><button class="btn btn-secondary" id="save-controls-btn" type="button">Save Controls</button></div>' +
        '<p class="muted small" style="margin-top:8px">Training completed: ' + esc(String(ctrl.trainingCompletedAt || 'not yet')) + ' &middot; Auto-send approved: ' + esc(String(ctrl.autoSendApprovedAt || 'not yet')) + '</p></section>';
    }
    view.innerHTML = '<div class="page-head"><div><h1>Integrations</h1><p>Honest connection status. No provider is enabled unless the operator configures and approves it.</p></div></div>' +
      '<div id="integrations-msg"></div>' +
      switchPanel +
      '<div class="grid grid-2">' + data.integrations.map(function (i) {
        return '<section class="panel"><div class="row-between"><h3>' + esc(i.name) + "</h3>" + statusBadge(i.status === "configured" || i.status === "polar_live_automatic" || i.status === "polar_sandbox_automatic" ? "active" : "not_configured") + "</div><p>" + esc(i.detail) + '</p><p class="muted small">Status: ' + esc(i.status) + (i.model ? " &middot; model: " + esc(i.model) : "") + (i.outboundSending ? " &middot; outbound sending: " + esc(i.outboundSending) : "") + "</p></section>";
      }).join("") + "</div>";
    bindOptional("save-controls-btn", "click", async function () {
      var btn = byId("save-controls-btn");
      btn.disabled = true;
      try {
        var body = {
          trainingMode: byId("tm-toggle").checked,
          autoSend: byId("as-toggle").checked,
          dailyLimit: Number(byId("dl-input").value) || 100
        };
        await api("/api/outreach/controls", { method: "PATCH", body: body });
        showMessage("integrations-msg", "Controls saved.", "ok");
      } catch (err) { showMessage("integrations-msg", err.message, "error"); }
      finally { btn.disabled = false; }
    });
    bindOptional("panic-btn", "click", async function () {
      if (!confirm("Stop all outreach sending immediately?")) return;
      try {
        await api("/api/outreach/controls", { method: "PATCH", body: { panic: true } });
        showMessage("integrations-msg", "Panic stop activated. Auto-send disabled.", "ok");
        renderRoute();
      } catch (err) { showMessage("integrations-msg", err.message, "error"); }
    });
  };

  views.billing = async function (view) {
    var results = await Promise.all([api("/api/billing"), api("/api/usage")]);
    var data = results[0];
    var usageData = results[1];
    var metrics = ["prospects", "campaignDrafts", "reports", "aiRuns"];
    var offer = data.foundingOffer;
    var availability = data.availability;
    var p = data.plan;
    var planLabel = esc(p.name) + (p.source === "founding_100" ? ' <span class="badge badge-ok">Founding 100 access</span>' : '');
    var entitlementLine = p.entitlement ? '<p class="muted small">Seat #' + esc(p.entitlement.seatNumber) + ' &middot; paid ' + esc(fmtDate(p.entitlement.paidAt)) + ' &middot; access until ' + esc(fmtDate(p.entitlement.accessExpiresAt)) + ' &middot; no auto-renew</p>' : '';
    var automatic = Boolean(data.billing && data.billing.automaticPayments);
    var paymentRows = (data.payments || []).length ? '<div class="table-wrap"><table><thead><tr><th>Created</th><th>Transaction</th><th>Status</th><th>Seat</th><th>Access until</th></tr></thead><tbody>' + data.payments.map(function (pay) {
      return '<tr><td>' + esc(fmtDate(pay.createdAt)) + '</td><td>' + esc(pay.providerTransactionIdMasked) + '</td><td>' + statusBadge(pay.status) + '</td><td>' + (pay.seatNumber || '—') + '</td><td>' + (pay.accessExpiresAt ? esc(fmtDate(pay.accessExpiresAt)) : '—') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="muted">No payments yet.</p>';
    var invoiceRows = (data.invoices || []).length ? '<div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Issued</th><th>Description</th><th>Amount</th><th>Status</th></tr></thead><tbody>' + data.invoices.map(function (inv) {
      return '<tr><td>' + esc(inv.number) + '</td><td>' + esc(fmtDate(inv.issuedAt)) + '</td><td>' + esc(inv.description) + '</td><td>$' + (inv.amountMinor / 100).toFixed(2) + ' ' + esc(inv.currency) + '</td><td>' + statusBadge(inv.status) + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="muted">No invoices yet. An invoice is issued after a payment is verified.</p>';
    var claimForm = data.canClaim
      ? '<form id="payment-claim-form"><div class="field"><label for="claim-tx">Payment transaction ID</label><input id="claim-tx" maxlength="128" required placeholder="From your payment receipt"><span class="hint">Copy the transaction ID from the payment details. Only the last 6 characters are shown after submission.</span></div><div class="field"><label for="claim-paid">Payment date (optional)</label><input id="claim-paid" type="datetime-local"></div><button class="btn" type="submit">Submit payment claim</button></form>'
      : '<p class="muted">Only the workspace owner can submit a payment claim.</p>';
    var buyNowBlock = automatic
      ? (data.canClaim
        ? '<div class="actions"><button class="btn" id="polar-buy-btn" type="button">Buy Now — $' + offer.priceUsd + ' with Polar</button></div><p class="muted small">You will approve a one-time USD ' + offer.priceUsd + '.00 payment at Polar Checkout. Access activates automatically after Polar confirms the payment.</p>'
        : '<p class="muted">Only the workspace owner can start the Polar checkout.</p>')
      : '<p class="muted">Automatic Polar Checkout is not enabled on this deployment. Use the payment claim below.</p>';
    var stepsBlock = automatic
      ? '<ol class="plan-list" style="margin-top:12px"><li>Click Buy Now. The server creates a Polar checkout for USD ' + offer.priceUsd + '.00.</li><li>Approve the payment at Polar Checkout.</li><li>Polar returns you here after payment.</li><li>After Polar confirms the completed payment, your seat and 365-day access activate automatically.</li></ol>'
      : '<ol class="plan-list" style="margin-top:12px"><li>Automatic Polar Checkout is not enabled on this deployment.</li><li>Contact the platform operator to enable Polar payments for your workspace.</li></ol>';
    view.innerHTML = '<div class="page-head"><div><h1>Usage &amp; billing</h1><p>Founding 100 annual access, plan limits, server-side metering, and invoices.</p></div></div>' +
      '<div id="billing-msg"></div>' +
      '<div class="alert alert-info">' + esc(data.billing.message) + '</div>' +
      '<section class="panel" style="margin-bottom:16px;border-color:#3f7bff"><div class="row-between"><h3>' + esc(offer.name) + '</h3><span class="badge">' + availability.confirmedPaid + ' / ' + offer.capacity + ' seats verified &middot; ' + availability.remaining + ' remaining</span></div>' +
      '<p class="price">$' + offer.priceUsd + '<small> one-time / ' + offer.accessDays + ' days &middot; no auto-renew</small></p>' +
      '<p>' + esc(offer.name) + ' grants Agency-level limits until ' + offer.accessDays + ' days after the verified payment time. Limited to the first ' + offer.capacity + ' verified companies.</p>' +
      buyNowBlock +
      stepsBlock +
      (availability.soldOut ? '<div class="alert alert-warn">All 100 Founding seats are taken.</div>' : '') +
      (automatic ? '' : '<div style="margin-top:12px">' + claimForm + '</div>') + '</section>' +
      '<div class="grid grid-2" style="margin-bottom:16px">' +
      '<section class="panel"><h3>Current plan: ' + planLabel + '</h3><p class="price">$' + p.priceMonthlyUsd + '<small>/month reference</small></p>' + entitlementLine + '<p class="muted small">Billing period ' + esc(usageData.period.month) + ' &middot; resets ' + esc(fmtDate(usageData.period.resetAt)) + ' &middot; AI runs this month: ' + data.aiUsage.runsThisMonth + ' (estimated tokens ' + data.aiUsage.estimatedTokensThisMonth + ')</p></section>' +
      '<section class="panel"><h3>This month\u2019s usage</h3><div class="table-wrap"><table><thead><tr><th>Metric</th><th>Used</th><th>Limit</th><th>Remaining</th></tr></thead><tbody>' +
      metrics.map(function (m) { var item = usageData.usage[m]; return "<tr><td>" + esc(m) + "</td><td>" + item.used + "</td><td>" + item.limit + "</td><td>" + item.remaining + (item.exceeded ? ' <span class="badge badge-danger">exceeded</span>' : "") + "</td></tr>"; }).join("") + "</tbody></table></div></section></div>" +
      '<div class="grid grid-2" style="margin-bottom:16px"><section class="panel"><h3>Payments</h3>' + paymentRows + '</section><section class="panel"><h3>Invoices</h3>' + invoiceRows + '</section></div>' +
      "<h3>Monthly plan limits (reference)</h3>" +
      '<div class="grid grid-3">' + usageData.catalog.map(function (pc) {
        return '<article class="card price-card"><h3>' + esc(pc.name) + '</h3><div class="price">$' + pc.priceMonthlyUsd + '<small>/month reference</small></div><ul class="plan-list"><li>' + pc.quotas.prospects.toLocaleString("en-US") + " prospects / month</li><li>" + pc.quotas.campaignDrafts.toLocaleString("en-US") + " drafts / month</li><li>" + pc.quotas.reports + " reports / month</li><li>" + pc.quotas.aiRuns.toLocaleString("en-US") + ' AI runs / month</li></ul><span class="badge">Monthly self-serve billing not enabled</span></article>';
      }).join("") + "</div>" +
      '<p class="muted small" style="margin-top:12px">' + esc(data.note) + ' ' + esc(usageData.note) + '</p>';
    bindOptional("payment-claim-form", "submit", async function (ev) {
      ev.preventDefault();
      var button = ev.currentTarget.querySelector("button[type=submit]");
      button.disabled = true;
      var body = { transactionId: byId("claim-tx").value.trim() };
      var paidLocal = byId("claim-paid").value;
      if (paidLocal) body.paidAt = new Date(paidLocal).toISOString();
      try {
        var res = await api("/api/billing/payments/claim", { method: "POST", body: body });
        state.billingMessage = { text: res.message, kind: "ok" };
        await views.billing(view);
      } catch (err) { showMessage("billing-msg", err.message, "error"); button.disabled = false; }
    });
    bindOptional("polar-buy-btn", "click", async function (ev) {
      var button = ev.currentTarget;
      button.disabled = true;
      try {
        var order = await api("/api/billing/polar/checkout", { method: "POST", body: {} });
        var checkoutUrl = order.url || order.checkoutUrl || order.approvalUrl;
        if (!checkoutUrl) throw new Error("Polar did not return a checkout link.");
        // GA4: track the CTA click (with the real checkout URL) and begin_checkout.
        try {
          var fire = function (name, params) {
            if (typeof window.gtag === "function") window.gtag("event", name, params);
            else if (Array.isArray(window.dataLayer)) window.dataLayer.push(Object.assign({ event: name }, params));
          };
          var pagePath = window.location.pathname + window.location.search;
          fire("cta_click", { page_path: pagePath, button_text: "Buy Now with Polar", section: "billing", link_url: checkoutUrl });
          fire("begin_checkout", { page_path: pagePath, currency: "USD", value: offer.priceUsd, items: [{ item_name: "Founding 100", price: offer.priceUsd, quantity: 1 }] });
        } catch (e) { /* tracking must not block checkout */ }
        window.location.href = checkoutUrl;
      } catch (err) { showMessage("billing-msg", err.message, "error"); button.disabled = false; }
    });
    if (state.billingMessage) { showMessage("billing-msg", state.billingMessage.text, state.billingMessage.kind); state.billingMessage = null; }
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

  var initPublicStats = function () {
    var bar = document.getElementById("seat-bar");
    var claimed = document.getElementById("claimed-seats");
    var remaining = document.getElementById("remaining-seats");
    var p = document.getElementById("stat-prospects");
    var e = document.getElementById("stat-emails");
    var a = document.getElementById("stat-agent-runs");
    if (!bar && !claimed && !remaining && !p && !e && !a) return;
    fetch("/api/billing/offer").then(function (r) { return r.json(); }).then(function (d) {
      var avail = (d && d.availability) || {};
      var rem = avail.remaining;
      var cl = avail.confirmedPaid;
      if (bar) bar.textContent = "Founding 100: " + rem + " of 100 seats remaining at $149 one-time (regular $999/mo).";
      if (claimed) claimed.textContent = cl;
      if (remaining) remaining.textContent = rem;
    }).catch(function () {});
    fetch("/api/public/stats").then(function (r) { return r.json(); }).then(function (d) {
      if (p) p.textContent = Number(d.prospectsDiscovered || 0).toLocaleString();
      if (e) e.textContent = Number(d.emailsVerified || 0).toLocaleString();
      if (a) a.textContent = Number(d.agentRuns || 0).toLocaleString();
    }).catch(function () {});
  };

  document.addEventListener("DOMContentLoaded", function () {
    initPublicStats();
    if (page === "login") initLogin();
    else if (page === "signup") initSignup();
    else if (page === "forgot") initForgot();
    else if (page === "reset") initReset();
    else if (page === "verify") initVerify();
    else if (page === "invite") initInvite();
    else if (page === "app") initApp();
  });

  // GA4 event tracking for ScaleFlow public pages.
  document.addEventListener("DOMContentLoaded", function () {
  try {
  (function ga4Tracking() {
    function gtag() { if (typeof window.gtag === "function") window.gtag.apply(null, arguments); }
    function pagePath() { return window.location.pathname + window.location.search; }
    function sectionOf(el) {
      var node = el;
      while (node && node !== document.body) {
        if (node.getAttribute && node.getAttribute("data-section")) return node.getAttribute("data-section");
        if (node.id) return node.id;
        node = node.parentElement;
      }
      return "";
    }
    function buttonText(el) {
      return (el.innerText || el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 100);
    }
    window.addEventListener("click", function (e) {
      var target = e.target && e.target.closest ? e.target.closest("a,button") : null;
      if (!target) return;
      var href = target.getAttribute("href") || target.getAttribute("data-href") || "";
      var text = buttonText(target);
      var section = sectionOf(target);
      var sendEvent = function (name, params, onDone) {
        var done = false;
        var finish = function () { if (done) return; done = true; if (typeof onDone === "function") onDone(); };
        params = params || {};
        params.event_callback = finish;
        gtag("event", name, params);
        window.setTimeout(finish, 500);
      };
      // Outbound clicks
      if (href && /^https?:\/\//i.test(href) && href.indexOf(window.location.origin) !== 0) {
        e.preventDefault();
        sendEvent("outbound_click", { page_path: pagePath(), button_text: text, section: section, link_url: href }, function () { window.location.href = href; });
        return;
      }
      // CTA clicks for important internal links/buttons
      if (target.id === "polar-buy-btn") return; // handled manually with checkout URL
      var isCta = target.hasAttribute("data-cta") || /signup|login|pricing|contact|offer|founding|demo|survey|checkout|start|buy|polar|claim/i.test(href + " " + text);
      if (isCta) {
        if (href && !/^#/.test(href) && target.tagName === "A") {
          e.preventDefault();
          sendEvent("cta_click", { page_path: pagePath(), button_text: text, section: section, link_url: href }, function () { window.location.href = href; });
        } else {
          gtag("event", "cta_click", { page_path: pagePath(), button_text: text, section: section, link_url: href });
        }
      }
    }, true);
    window.addEventListener("submit", function (e) {
      var form = e.target;
      if (!form || form.tagName !== "FORM") return;
      var name = form.getAttribute("name") || form.getAttribute("id") || "form";
      var isLead = /lead|contact|signup|demo|survey/i.test(name + " " + (form.getAttribute("action") || ""));
      gtag("event", isLead ? "lead_submit" : "form_submit", { page_path: pagePath(), form_name: name });
    }, true);
  })();
  } catch (e) { window.__gaTrackingError = String(e && e.message ? e.message : e); }
  });
})();
`;
