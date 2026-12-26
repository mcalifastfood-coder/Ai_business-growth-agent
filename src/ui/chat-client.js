export const CHAT_JS = String.raw`
(function () {
  if (window.__sfChatLoaded) return; window.__sfChatLoaded = true;
  var sessionId = (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now());
  var conversationId = null;
  var panel, btn, input, messages, sending = false;
  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function build() {
    btn = el("button", "sf-chat-btn"); btn.type = "button"; btn.setAttribute("aria-label", "Open chat"); btn.innerHTML = "💬";
    panel = el("div", "sf-chat-panel"); panel.hidden = true;
    var head = el("div", "sf-chat-head");
    var title = el("span"); title.textContent = "ScaleFlow Assistant";
    var close = el("button", "sf-chat-close"); close.type = "button"; close.setAttribute("aria-label", "Close chat"); close.textContent = "×";
    close.addEventListener("click", function(){ panel.hidden = true; });
    head.appendChild(title); head.appendChild(close);
    messages = el("div", "sf-chat-messages");
    var form = el("form", "sf-chat-form");
    input = el("input", "sf-chat-input"); input.type = "text"; input.placeholder = "Ask about ScaleFlow…"; input.setAttribute("aria-label","Message");
    var send = el("button", "sf-chat-send"); send.type = "submit"; send.textContent = "Send";
    form.appendChild(input); form.appendChild(send);
    form.addEventListener("submit", onSubmit);
    panel.appendChild(head); panel.appendChild(messages); panel.appendChild(form);
    document.body.appendChild(btn); document.body.appendChild(panel);
    btn.addEventListener("click", function(){ panel.hidden = !panel.hidden; if (!panel.hidden) input.focus(); });
  }
  function addMsg(role, text) {
    var m = el("div", "sf-chat-msg sf-chat-" + role); m.textContent = text; messages.appendChild(m); messages.scrollTop = messages.scrollHeight;
  }
  async function onSubmit(e) {
    e.preventDefault();
    var text = input.value.trim(); if (!text || sending) return;
    sending = true; input.value = ""; addMsg("user", text);
    try {
      var csrf = (document.cookie.match(/__Host-csrf=([^;]+)/) || [])[1] || "";
      var res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json", "x-csrf-token": csrf }, body: JSON.stringify({ message: text, sessionId: sessionId, conversationId: conversationId, language: (navigator.language || "").slice(0,2) }) });
      var data = await res.json();
      if (data && data.conversationId) conversationId = data.conversationId;
      addMsg("assistant", (data && data.reply) ? data.reply : "Sorry, I could not answer. Please visit /contact.");
    } catch (err) {
      addMsg("assistant", "Network error. Please visit /contact.");
    } finally { sending = false; }
  }
  function init() { build(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
`;