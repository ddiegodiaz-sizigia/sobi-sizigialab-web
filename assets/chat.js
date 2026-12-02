/* Chat con IA de Tok: tarjeta en Hoy y conversación en una hoja sobre la pantalla.
   Se carga desde assets/hoy.js (no suma código a rueda_final.html, regla 2). El servidor es worker/index.mjs (POST /api/chat):
   ahí están las reglas, el tope mensual y la detección de urgencias y crisis. Historial: tabla chat_messages (solo la persona lee).
   Interruptor: la tarjeta aparece solo si GET /api/chat responde on (Cloudflare tiene ANTHROPIC_API_KEY), o en ?demo=1.
   Núcleo puro exportado para Node (tests/chat.test.mjs). */
(function (root) {
  'use strict';

  // ---------- Núcleo puro ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Texto simple a HTML: escapa, **negrita**, listas con guion y saltos de línea.
  function fmt(text) {
    var lines = esc(text).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').split('\n'), out = '', list = false;
    lines.forEach(function (l) {
      var m = /^\s*[-•*]\s+(.*)$/.exec(l);
      if (m) { if (!list) { out += '<ul>'; list = true; } out += '<li>' + m[1] + '</li>'; return; }
      if (list) { out += '</ul>'; list = false; }
      out += l.trim() ? '<p>' + l + '</p>' : '';
    });
    return out + (list ? '</ul>' : '');
  }
  var ERRORS = {
    sesion: 'Tu sesión venció. Vuelve a entrar para seguir conversando.',
    apagado: 'El chat todavía no está disponible.',
    menor: 'El chat de Tok es para mayores de 18 años.',
    perfil: 'Completa tu perfil para usar el chat.',
    mensaje: 'Escribe un mensaje de hasta 2.000 caracteres.',
    ia: 'Tok no pudo responder ahora. Intenta de nuevo en un momento.',
    red: 'Sin conexión. Revisa tu internet e intenta de nuevo.'
  };
  function errorText(code) { return ERRORS[code] || 'Algo falló. Intenta de nuevo en un momento.'; }
  function quotaText(used, limit) {
    if (used == null || !limit) return '';
    var left = Math.max(0, limit - used);
    return left === 0 ? 'Usaste los ' + limit + ' mensajes de este mes.' : 'Te quedan ' + left + ' de ' + limit + ' mensajes este mes.';
  }
  var DEMO_REPLY = 'En la demo, Tok responde con un ejemplo. Con tu plan de sueño, un buen paso es despertar a la misma hora los 7 días ' +
    '(más o menos 30 minutos) y salir 10 minutos a la luz natural antes de las 10:00.\n\n¿A qué hora te despiertas hoy los días de semana?';
  var SUGGEST = ['¿Cómo voy con mi plan?', '¿Qué hago si dormí mal?', 'Dame una idea de desayuno con proteína'];

  var core = { fmt: fmt, errorText: errorText, quotaText: quotaText, ERRORS: ERRORS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  // ---------- Pantalla ----------
  var ui = { on: null, probing: false, open: false, loaded: false, msgs: [], used: null, limit: null, busy: false, err: '' };
  function demo() { return typeof isDemoMode !== 'undefined' && isDemoMode; }
  function repaintHoy() { if (typeof render === 'function') render(); }

  var CSS = '.ch-card{background:var(--paper,#fff);border:1px solid var(--line,#e5e0d5);border-radius:16px;padding:18px;margin:16px 0}' +
    '.ch-eyebrow{font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#6b6557)}' +
    '.ch-card h3{font-family:Georgia,"Times New Roman",serif;font-weight:400;font-size:22px;margin:6px 0 8px}.ch-card p{margin:0 0 14px;color:var(--muted,#6b6557);font-size:15px}' +
    '.ch-back{position:fixed;inset:0;background:rgba(29,29,26,.35);z-index:60;display:flex;align-items:flex-end;justify-content:center}' +
    '.ch-sheet{background:var(--paper,#fff);width:100%;max-width:560px;height:92vh;display:flex;flex-direction:column;border-radius:18px 18px 0 0;box-sizing:border-box}' +
    '@media (min-width:700px){.ch-back{align-items:center}.ch-sheet{border-radius:18px;height:86vh}}' +
    '.ch-top{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid var(--line,#e5e0d5)}' +
    '.ch-top b{font-family:Georgia,"Times New Roman",serif;font-weight:400;font-size:20px}.ch-x{border:none;background:none;font-size:15px;color:var(--muted,#6b6557);cursor:pointer;font-family:inherit;padding:6px}' +
    '.ch-list{flex:1;overflow:auto;padding:16px 18px;display:flex;flex-direction:column;gap:10px}' +
    '.ch-m{max-width:86%;padding:10px 14px;border-radius:16px;font-size:15.5px;line-height:1.45}.ch-m p{margin:0 0 6px}.ch-m p:last-child{margin:0}.ch-m ul{margin:4px 0;padding-left:20px}' +
    '.ch-m.u{align-self:flex-end;background:var(--ink,#1d1d1a);color:#fff;border-bottom-right-radius:4px}' +
    '.ch-m.a{align-self:flex-start;background:var(--gray-bg,#f1eee7);color:var(--ink,#1d1d1a);border-bottom-left-radius:4px}' +
    '.ch-m.alert{background:#fdecea;border:1px solid #f1b8b0}.ch-m.wait{color:var(--muted,#6b6557);font-style:italic}' +
    '.ch-hello{color:var(--muted,#6b6557);font-size:15px}.ch-sug{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}' +
    '.ch-sug button{border:1px solid var(--line,#e5e0d5);background:#fff;border-radius:999px;padding:8px 12px;font-size:14px;cursor:pointer;font-family:inherit;color:var(--ink,#1d1d1a)}' +
    '.ch-foot{border-top:1px solid var(--line,#e5e0d5);padding:10px 14px 14px}.ch-row{display:flex;gap:8px;align-items:flex-end}' +
    '.ch-row textarea{flex:1;min-height:44px;max-height:140px;border:1px solid var(--line,#e5e0d5);border-radius:12px;padding:10px 12px;font-family:inherit;font-size:16px;box-sizing:border-box;resize:none;background:#fff}' +
    '.ch-note{font-size:12.5px;color:var(--muted,#6b6557);margin-top:8px}.ch-err{color:var(--red,#b3261e);font-size:14px;margin-bottom:8px}';
  function ensureCss() { if (!document.getElementById('ch-css')) { var s = document.createElement('style'); s.id = 'ch-css'; s.textContent = CSS; document.head.appendChild(s); } }

  function probe() {
    if (ui.on !== null || ui.probing) return;
    if (demo()) { ui.on = true; return; }
    ui.probing = true;
    fetch('/api/chat', { method: 'GET', credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : { on: false }; })
      .then(function (d) { ui.on = !!(d && d.on); }, function () { ui.on = false; })
      .then(function () { ui.probing = false; if (ui.on) repaintHoy(); });
  }

  function hoyCard() {
    probe();
    if (!ui.on) return '';
    ensureCss();
    return '<section class="ch-card"><div class="ch-eyebrow">Conversa con Tok</div><h3>¿Tienes una duda sobre tus hábitos?</h3>' +
      '<p>Pregúntale a Tok sobre tu plan, tu registro o cómo dar el siguiente paso. Educación y hábitos, no indicación médica.</p>' +
      '<button class="btn" onclick="TokChat.open()">Abrir conversación</button></section>';
  }

  function sheet() { return document.getElementById('ch-back'); }
  function paint() {
    var back = sheet(); if (!back) return;
    var list = '';
    if (!ui.loaded) list = '<div class="ch-hello">Cargando…</div>';
    else if (!ui.msgs.length) list = '<div class="ch-hello">Hola, soy Tok. Puedo ayudarte con tus hábitos de sueño, movimiento, nutrición, estrés, relaciones y sustancias.' +
      '<div class="ch-sug">' + SUGGEST.map(function (s, i) { return '<button type="button" onclick="TokChat.suggest(' + i + ')">' + esc(s) + '</button>'; }).join('') + '</div></div>';
    ui.msgs.forEach(function (m) {
      var cls = m.role === 'user' ? 'u' : 'a' + (m.flag === 'crisis' || m.flag === 'urgencia' ? ' alert' : '');
      list += '<div class="ch-m ' + cls + '">' + (m.role === 'user' ? '<p>' + esc(m.content).replace(/\n/g, '<br>') + '</p>' : fmt(m.content)) + '</div>';
    });
    if (ui.busy) list += '<div class="ch-m a wait">Tok está escribiendo…</div>';
    back.querySelector('.ch-list').innerHTML = list;
    back.querySelector('.ch-err').textContent = ui.err;
    back.querySelector('.ch-err').style.display = ui.err ? '' : 'none';
    back.querySelector('.ch-q').textContent = quotaText(ui.used, ui.limit);
    back.querySelector('.ch-send').disabled = ui.busy;
    var l = back.querySelector('.ch-list'); l.scrollTop = l.scrollHeight;
  }

  function load() {
    if (demo()) { ui.loaded = true; ui.used = 3; ui.limit = 60; return paint(); }
    Promise.all([
      supabaseClient.from('chat_messages').select('role,content,flag,created_at').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(60),
      supabaseClient.rpc('chat_quota')
    ]).then(function (rs) {
      if (rs[0].error) ui.err = 'No se pudo cargar tu conversación.'; else ui.msgs = (rs[0].data || []).slice().reverse();
      if (!rs[1].error && rs[1].data) { ui.used = rs[1].data.used; ui.limit = rs[1].data.limit; }
      ui.loaded = true; paint();
    }, function () { ui.err = errorText('red'); ui.loaded = true; paint(); });
  }

  function open() {
    ensureCss();
    if (!sheet()) {
      var back = document.createElement('div'); back.id = 'ch-back'; back.className = 'ch-back';
      back.innerHTML = '<div class="ch-sheet" role="dialog" aria-modal="true" aria-label="Conversación con Tok">' +
        '<div class="ch-top"><b>Tok</b><button type="button" class="ch-x" onclick="TokChat.close()">Cerrar</button></div>' +
        '<div class="ch-list" aria-live="polite"></div>' +
        '<div class="ch-foot"><div class="ch-err" role="alert"></div><div class="ch-row"><textarea class="ch-in" rows="1" maxlength="2000" placeholder="Escribe tu pregunta"></textarea>' +
        '<button type="button" class="btn ch-send" onclick="TokChat.send()">Enviar</button></div>' +
        '<div class="ch-note">Tok es una IA: entrega educación y hábitos, no indicación médica. Si es urgente, llama al 131 (SAMU). Apoyo emocional: *4141. <span class="ch-q"></span></div></div></div>';
      back.addEventListener('click', function (e) { if (e.target === back) close(); });
      back.querySelector('.ch-in').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
      document.body.appendChild(back);
    }
    ui.open = true; ui.err = '';
    if (!ui.loaded) load(); else paint();
    setTimeout(function () { var i = sheet() && sheet().querySelector('.ch-in'); if (i) i.focus(); }, 50);
  }
  function close() { var b = sheet(); if (b) b.remove(); ui.open = false; }

  function send(text) {
    var input = sheet() && sheet().querySelector('.ch-in');
    var msg = String(text != null ? text : input ? input.value : '').trim();
    if (!msg || ui.busy) return;
    if (msg.length > 2000) { ui.err = errorText('mensaje'); return paint(); }
    if (input) input.value = '';
    ui.err = ''; ui.busy = true; ui.msgs.push({ role: 'user', content: msg }); paint();
    var done = function (d) {
      ui.busy = false;
      if (d.reply) { ui.msgs.push({ role: 'assistant', content: d.reply, flag: d.flag || null }); }
      else { ui.err = errorText(d.error); if (d.error !== 'ia') { ui.msgs.pop(); if (input) input.value = msg; } }
      if (d.used != null) { ui.used = d.used; ui.limit = d.limit; }
      paint();
    };
    if (demo()) { setTimeout(function () { done({ reply: DEMO_REPLY, used: (ui.used || 0) + 1, limit: 60 }); }, 600); return; }
    supabaseClient.auth.getSession().then(function (s) {
      var token = s && s.data && s.data.session && s.data.session.access_token;
      if (!token) return done({ error: 'sesion' });
      return fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ message: msg }) })
        .then(function (r) { return r.json().catch(function () { return { error: r.ok ? '' : 'ia' }; }); })
        .then(done);
    }).catch(function () { done({ error: 'red' }); });
  }

  root.TokChat = Object.assign({}, core, {
    hoyCard: hoyCard, open: open, close: close, send: function () { send(); },
    suggest: function (i) { send(SUGGEST[i]); }
  });
})(typeof window !== 'undefined' ? window : globalThis);
