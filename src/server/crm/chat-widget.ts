// The embeddable live chat widget: <script src="https://<ownvero_crm>/api/public/chat/widget.js" async></script>
// It renders into the host page without an iframe. Every message is inserted as text, never as markup.

const css = [
  '.ownvero-crm-chat{position:fixed;right:16px;bottom:16px;z-index:2147483000;font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a}',
  '.ownvero-crm-chat *{box-sizing:border-box}',
  '.ownvero-crm-chat button,.ownvero-crm-chat input,.ownvero-crm-chat textarea{font:inherit}',
  '.ownvero-crm-chat-launcher{min-height:48px;padding:0 20px;border:0;border-radius:999px;background:#1d4ed8;color:#fff;font-weight:600;cursor:pointer;box-shadow:0 6px 20px rgba(15,23,42,.25)}',
  '.ownvero-crm-chat button:focus-visible,.ownvero-crm-chat input:focus-visible,.ownvero-crm-chat textarea:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}',
  '.ownvero-crm-chat-panel{display:flex;flex-direction:column;gap:8px;width:min(360px,calc(100vw - 32px));max-height:min(560px,calc(100vh - 96px));margin-bottom:12px;padding:16px;border-radius:16px;background:#fff;border:1px solid #cbd5e1;box-shadow:0 12px 40px rgba(15,23,42,.25)}',
  '.ownvero-crm-chat-panel[hidden]{display:none}',
  '.ownvero-crm-chat-head{display:flex;align-items:center;justify-content:space-between;gap:8px}',
  '.ownvero-crm-chat-head h2{margin:0;font-size:17px}',
  '.ownvero-crm-chat-close{min-width:44px;min-height:44px;border:0;background:transparent;font-size:24px;cursor:pointer;color:#334155}',
  '.ownvero-crm-chat-intro{margin:0;color:#334155}',
  '.ownvero-crm-chat-log{flex:1;min-height:60px;overflow-y:auto;margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}',
  '.ownvero-crm-chat-log li{max-width:85%;padding:8px 10px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere}',
  '.ownvero-crm-chat-log .visitor{align-self:flex-end;background:#dbeafe}',
  '.ownvero-crm-chat-log .team{align-self:flex-start;background:#f1f5f9}',
  '.ownvero-crm-chat-log small{display:block;font-size:12px;color:#475569}',
  '.ownvero-crm-chat-form{display:flex;flex-direction:column;gap:6px}',
  '.ownvero-crm-chat-form[hidden]{display:none}',
  '.ownvero-crm-chat-form label{font-size:13px;font-weight:600}',
  '.ownvero-crm-chat-form textarea,.ownvero-crm-chat-form input[type=email]{width:100%;padding:8px;border:1px solid #94a3b8;border-radius:8px;background:#fff;color:#0f172a}',
  '.ownvero-crm-chat-form textarea{min-height:64px;resize:vertical}',
  '.ownvero-crm-chat-consent{display:flex;gap:8px;align-items:flex-start;font-weight:400!important}',
  '.ownvero-crm-chat-consent input{margin-top:3px}',
  '.ownvero-crm-chat-hp{position:absolute!important;left:-10000px;width:1px;height:1px;overflow:hidden}',
  '.ownvero-crm-chat-send{min-height:44px;border:0;border-radius:8px;background:#1d4ed8;color:#fff;font-weight:600;cursor:pointer}',
  '.ownvero-crm-chat-send[disabled]{opacity:.6;cursor:progress}',
  '.ownvero-crm-chat-status{margin:0;min-height:1em;font-size:13px;color:#b91c1c}',
].join('');

const script = `(function () {
  if (window.__ownvero_crmChat) return;
  window.__ownvero_crmChat = true;
  var current = document.currentScript;
  var api = current && current.src ? new URL(current.src).origin : location.origin;
  var key = 'ownvero-crm-chat:' + api;
  function load() { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function save(value) { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch (e) { /* storage blocked */ } }
  var token = load(), last = 0, timer = null, emailSaved = false, seen = {};
  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    for (var name in attrs) node.setAttribute(name, attrs[name]);
    if (text != null) node.textContent = text;
    return node;
  }
  function clientId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = bytes[6] & 15 | 64; bytes[8] = bytes[8] & 63 | 128;
    var hex = Array.prototype.map.call(bytes, function (b) { return (b + 256).toString(16).slice(1); }).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }
  function call(path, method, body) {
    var headers = { accept: 'application/json' };
    if (body) headers['content-type'] = 'application/json';
    if (token) headers['x-ownvero-crm-chat-token'] = token;
    return fetch(api + '/api/public/chat' + path, { method: method || 'GET', headers: headers, credentials: 'omit', body: body ? JSON.stringify(body) : undefined })
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          if (response.ok) return data;
          var error = new Error(data.error || 'The message could not be sent. Try again in a moment.');
          error.status = response.status;
          throw error;
        });
      });
  }
  call('/config').then(function (config) {
    if (!config.enabled) return;
    var style = el('style', { id: 'ownvero-crm-chat-css' }, ${JSON.stringify(css)});
    document.head.appendChild(style);
    var root = el('div', { class: 'ownvero-crm-chat' });
    var panel = el('section', { id: 'ownvero-crm-chat-panel', class: 'ownvero-crm-chat-panel', 'aria-label': 'Live chat', hidden: '' });
    var head = el('div', { class: 'ownvero-crm-chat-head' });
    head.appendChild(el('h2', {}, 'Chat with us'));
    var close = el('button', { type: 'button', class: 'ownvero-crm-chat-close', 'aria-label': 'Close chat' }, '\\u00d7');
    head.appendChild(close);
    panel.appendChild(head);
    panel.appendChild(el('p', { class: 'ownvero-crm-chat-intro' }, config.online ? config.greeting : config.offlineMessage));
    var log = el('ol', { class: 'ownvero-crm-chat-log', 'aria-live': 'polite', 'aria-label': 'Messages' });
    panel.appendChild(log);
    var form = el('form', { class: 'ownvero-crm-chat-form', novalidate: '' });
    form.appendChild(el('label', { for: 'ownvero-crm-chat-message' }, 'Message'));
    var text = el('textarea', { id: 'ownvero-crm-chat-message', name: 'message', maxlength: '2000', required: '' });
    form.appendChild(text);
    var identity = el('div', { class: 'ownvero-crm-chat-form' });
    identity.appendChild(el('label', { for: 'ownvero-crm-chat-email' }, 'Email (optional, so we can follow up)'));
    var email = el('input', { id: 'ownvero-crm-chat-email', name: 'email', type: 'email', autocomplete: 'email', maxlength: '254' });
    identity.appendChild(email);
    var consentLabel = el('label', { class: 'ownvero-crm-chat-consent' });
    var consent = el('input', { type: 'checkbox', name: 'consent' });
    consentLabel.appendChild(consent);
    consentLabel.appendChild(el('span', {}, config.consentLabel));
    identity.appendChild(consentLabel);
    form.appendChild(identity);
    var trap = el('div', { class: 'ownvero-crm-chat-hp', 'aria-hidden': 'true' });
    trap.appendChild(el('label', { for: 'ownvero-crm-chat-website' }, 'Website'));
    var website = el('input', { id: 'ownvero-crm-chat-website', name: 'website', tabindex: '-1', autocomplete: 'off' });
    trap.appendChild(website);
    form.appendChild(trap);
    var status = el('p', { class: 'ownvero-crm-chat-status', role: 'status' });
    form.appendChild(status);
    var send = el('button', { type: 'submit', class: 'ownvero-crm-chat-send' }, 'Send');
    form.appendChild(send);
    panel.appendChild(form);
    var launcher = el('button', { type: 'button', class: 'ownvero-crm-chat-launcher', 'aria-expanded': 'false', 'aria-controls': 'ownvero-crm-chat-panel' }, 'Chat with us');
    root.appendChild(panel);
    root.appendChild(launcher);
    document.body.appendChild(root);

    function render(state) {
      (state.messages || []).forEach(function (message) {
        if (seen[message.id]) return;
        seen[message.id] = true;
        last = Math.max(last, Number(message.id));
        var item = el('li', { class: message.author === 'team' ? 'team' : 'visitor' });
        item.appendChild(el('small', {}, message.author === 'team' ? 'Team' : 'You'));
        item.appendChild(document.createTextNode(message.body));
        log.appendChild(item);
        log.scrollTop = log.scrollHeight;
      });
      emailSaved = Boolean(state.emailSaved);
      identity.hidden = emailSaved;
      if (state.status === 'closed') status.textContent = 'The team closed this chat. Send a message to reopen it.';
    }
    function ended() {
      token = null; last = 0; seen = {}; save(null);
      while (log.firstChild) log.removeChild(log.firstChild);
      identity.hidden = false;
    }
    function poll() {
      clearTimeout(timer);
      if (!token || panel.hidden) return;
      call('/messages?after=' + last).then(render, function (error) {
        if (error.status === 404) { ended(); status.textContent = 'This chat has ended. Send a message to start a new one.'; }
      }).then(function () {
        if (!panel.hidden) timer = setTimeout(poll, document.visibilityState === 'visible' ? 4000 : 15000);
      });
    }
    function toggle(open) {
      panel.hidden = !open;
      launcher.setAttribute('aria-expanded', String(open));
      if (open) { text.focus(); poll(); } else { clearTimeout(timer); launcher.focus(); }
    }
    launcher.addEventListener('click', function () { toggle(panel.hidden); });
    close.addEventListener('click', function () { toggle(false); });
    panel.addEventListener('keydown', function (event) { if (event.key === 'Escape') toggle(false); });
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var message = text.value.trim();
      if (!message) { status.textContent = 'Type a message.'; text.focus(); return; }
      var address = emailSaved ? '' : email.value.trim();
      if (address && !email.checkValidity()) { status.textContent = 'Enter a valid email address or leave it empty.'; email.focus(); return; }
      send.disabled = true;
      status.textContent = '';
      var body = { message: message, clientId: clientId(), email: address || undefined, consent: address ? consent.checked : undefined, website: website.value };
      if (!token) body.pageUrl = location.href.slice(0, 500);
      call(token ? '/messages' : '', 'POST', body).then(function (state) {
        if (state.token) { token = state.token; save(token); }
        text.value = '';
        render(state);
        if (address && !state.emailSaved) status.textContent = 'Your email could not be saved. The team can still reply here.';
        poll();
      }, function (error) {
        if (error.status === 404 && token) { ended(); status.textContent = 'This chat has ended. Send your message again to start a new one.'; }
        else status.textContent = error.message;
      }).then(function () { send.disabled = false; });
    });
  }, function () { /* chat unavailable: render nothing */ });
})();`;

export function chatWidgetScript() {
  return script;
}
