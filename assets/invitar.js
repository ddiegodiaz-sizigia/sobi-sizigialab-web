// Invitar personas desde equipo.html: el profesional crea un link reutilizable que pide ciertos datos y lo manda por WhatsApp.
// Cada persona que lo abre elige qué comparte dentro de lo pedido y acepta el consentimiento (mi-equipo.js). El profesional pide; la persona concede.
// Backend: supabase/migrations/20261208_invitacion_profesional.sql (create_care_invite, my_care_invite, revoke_care_invite).
// Núcleo puro exportado para Node (tests/invitar.test.mjs). Los tipos de dato vienen de mi-equipo.js (una sola lista).
(function (root) {
  'use strict';
  var Q = typeof module !== 'undefined' && module.exports ? require('./mi-equipo.js') : root.SizigiaEquipo;
  var DEFAULT_SCOPES = ['semaforo'];
  var CODE_RE = /^[2-9a-hjkmnp-z]{10}$/;

  // ---------- Núcleo puro ----------
  function inviteUrl(origin, code) { return String(origin || '').replace(/\/+$/, '') + '/rueda_final.html?i=' + code; }
  function scopeLabels(keys) {
    var by = {}; Q.SCOPES.forEach(function (s) { by[s.key] = s.label; });
    return Q.normalizeScopes(keys).map(function (k) { return by[k]; });
  }
  function listText(items) {
    if (items.length < 2) return items.join('');
    return items.slice(0, -1).join(', ') + ' y ' + items[items.length - 1];
  }
  // Mensaje para WhatsApp. Sin datos de salud; el coach lo puede editar antes de enviarlo.
  function waText(url, scopes) {
    return 'Hola, te invito a Tok para acompañarte mejor. Abre este link, entra con tu correo y tú eliges qué me compartes (te pido: ' +
      listText(scopeLabels(scopes).map(function (s) { return s.toLowerCase(); })) + '). Puedes cambiarlo o retirarlo cuando quieras. ' + url;
  }
  function waLink(text) { return 'https://wa.me/?text=' + encodeURIComponent(text); }
  function joinedText(n) { n = Number(n) || 0; return n === 0 ? 'Nadie se ha sumado con este link todavía' : n === 1 ? '1 persona se sumó con este link' : n + ' personas se sumaron con este link'; }
  function validCode(c) { return CODE_RE.test(String(c || '')); }

  var core = { DEFAULT_SCOPES: DEFAULT_SCOPES, inviteUrl: inviteUrl, scopeLabels: scopeLabels, listText: listText, waText: waText, waLink: waLink, joinedText: joinedText, validCode: validCode };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  // ---------- Pantalla ----------
  // st.invite: null (sin link) | { code, scopes, created_at, joined }. st.edit: null | { scopes } (eligiendo datos para un link nuevo)
  var st = { sb: null, demo: false, origin: '', loaded: false, loading: false, invite: null, edit: null, busy: false, msg: '', err: '', open: null };
  var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var css = '.inv{background:var(--paper);border:1px solid var(--line);border-radius:12px;margin-bottom:12px}.inv>summary{list-style:none;cursor:pointer;padding:11px 14px;display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:14px}' +
    '.inv>summary::-webkit-details-marker{display:none}.inv>summary b{font-size:14.5px}.inv-b{padding:0 14px 14px}.inv-sub{font-size:12.5px;color:var(--muted);line-height:1.5}' +
    '.inv-link{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0 6px}.inv-link input{flex:1 1 240px;margin:0;font-family:ui-monospace,Consolas,monospace;font-size:13px;background:#f6f5f3}' +
    '.inv-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.inv-acts a.btn{text-decoration:none}.inv-acts a.btn.primary{color:#fff}.inv-tags{display:flex;gap:5px;flex-wrap:wrap;margin:6px 0}' +
    '.inv-tag{font-size:12px;padding:2px 8px;border-radius:999px;background:#f1efec}.inv-opt{display:flex;gap:8px;align-items:flex-start;padding:5px 0;font-size:13px;border-top:1px dashed var(--line)}' +
    '.inv-opt input{width:auto;margin:3px 0 0}.inv-opt small{display:block;color:var(--muted);font-size:11.5px;line-height:1.4}.inv-ok{font-size:12.5px;color:#065f46;margin-top:8px}.inv-err{font-size:12.5px;color:#b91c1c;margin-top:8px}' +
    '.inv-warn{font-size:12.5px;background:#fef3c7;border-radius:8px;padding:7px 10px;margin-top:8px}';
  function ensureCss() { if (!document.getElementById('invitar-css')) { var s = document.createElement('style'); s.id = 'invitar-css'; s.textContent = css; document.head.appendChild(s); } }

  async function load() {
    if (st.loading || st.loaded) return;
    st.loading = true;
    if (st.demo) {
      st.invite = { code: 'k7m4pq9tzx', scopes: ['semaforo', 'lesiones', 'equipo'], created_at: new Date(Date.now() - 6 * 864e5).toISOString(), joined: 4 };
    } else {
      var r = await st.sb.rpc('my_care_invite');
      if (r.error) { console.warn('my_care_invite', r.error); st.err = 'No se pudo cargar tu link de invitación.'; }
      else st.invite = (r.data || [])[0] || null;
    }
    st.loading = false; st.loaded = true; paint();
  }
  function paint() { var el = document.getElementById('inv_box'); if (el) el.outerHTML = html(); }

  function pickerHTML(selected) {
    return Q.SCOPES.map(function (s) {
      return '<label class="inv-opt"><input type="checkbox" value="' + s.key + '"' + (selected.indexOf(s.key) >= 0 ? ' checked' : '') + ' onchange="SizigiaInvitar.toggle(this)">' +
        '<span><b>' + E(s.label) + '</b><small>' + E(s.desc) + (s.sensitive ? '. Dato especialmente sensible: pídelo solo si lo necesitas para acompañarla.' : '') + '</small></span></label>';
    }).join('');
  }
  // Plan del profesional (assets/limites.js): cupos, tope y personas en pausa. Va arriba de todo.
  function bodyHTML() {
    if (!st.loaded) return '<div class="inv-sub">Cargando…</div>';
    var h = root.SizigiaLimites ? root.SizigiaLimites.boxHTML() : '';
    if (st.edit) {
      h += '<div class="inv-sub" style="margin-bottom:6px">¿Qué datos le pides a quien se sume? Cada persona ve tu pedido y elige qué te comparte; puede desmarcar cualquiera.</div>' + pickerHTML(st.edit.scopes);
      if (st.invite) h += '<div class="inv-warn">Al crear un link nuevo, el actual deja de funcionar. Quienes ya se sumaron siguen igual.</div>';
      h += '<div class="inv-acts"><button class="btn primary" onclick="SizigiaInvitar.create()"' + (st.busy ? ' disabled' : '') + '>' + (st.busy ? 'Creando…' : 'Crear link') + '</button>' +
        (st.invite ? '<button class="btn" onclick="SizigiaInvitar.cancel()">Cancelar</button>' : '') + '</div>';
    } else if (st.invite) {
      var url = inviteUrl(st.origin, st.invite.code);
      h += '<div class="inv-sub">Mándalo por WhatsApp o pégalo en tu grupo. Cada persona entra con su correo, ve lo que pides y elige qué te comparte. Aparece en tu panel apenas acepta.</div>';
      h += '<div class="inv-link"><input type="text" id="inv_url" readonly value="' + E(url) + '" onclick="this.select()"><button class="btn" onclick="SizigiaInvitar.copy()">Copiar</button></div>';
      h += '<div class="inv-sub">Pides: </div><div class="inv-tags">' + scopeLabels(st.invite.scopes).map(function (l) { return '<span class="inv-tag">' + E(l) + '</span>'; }).join('') + '</div>';
      h += '<div class="inv-sub">' + E(joinedText(st.invite.joined)) + '.</div>';
      h += '<div class="inv-acts"><a class="btn primary" href="' + E(waLink(waText(url, st.invite.scopes))) + '" target="_blank" rel="noopener">Enviar por WhatsApp</a>' +
        '<button class="btn" onclick="SizigiaInvitar.edit()">Cambiar lo que pides</button><button class="btn" onclick="SizigiaInvitar.revoke()">Desactivar link</button></div>';
    } else {
      h += '<div class="inv-sub">Crea un link para sumar a tus personas sin pedirles que te inviten una por una. Lo mandas una vez, por WhatsApp o en tu grupo.</div>';
      h += '<div class="inv-acts"><button class="btn primary" onclick="SizigiaInvitar.edit()">Crear link de invitación</button></div>';
    }
    if (st.msg) h += '<div class="inv-ok">' + E(st.msg) + '</div>';
    if (st.err) h += '<div class="inv-err">' + E(st.err) + '</div>';
    return h;
  }
  // Abierta si no hay nadie en el panel o si se está editando; si no, plegada con el resumen.
  function html() {
    ensureCss();
    if (!st.loaded) load();
    var lv = root.SizigiaLimites ? root.SizigiaLimites.level(root.SizigiaLimites.state()) : 'ok';
    var open = st.open != null ? st.open : (st.edit != null || st.emptyPanel || lv === 'paused' || lv === 'full');
    var plan = root.SizigiaLimites ? root.SizigiaLimites.summary() : '';
    var sum = plan ? (st.invite ? 'Link activo · ' : '') + plan : st.invite ? 'Link activo · ' + joinedText(st.invite.joined).replace(' con este link', '').toLowerCase() : 'Suma a tus personas con un link';
    return '<details class="inv" id="inv_box"' + (open ? ' open' : '') + ' ontoggle="SizigiaInvitar.setOpen(this.open)"><summary><span><b>Invitar personas</b> <span class="inv-sub">· ' + E(sum) + '</span></span><span class="inv-sub">Ver</span></summary>' +
      '<div class="inv-b">' + bodyHTML() + '</div></details>';
  }

  async function create() {
    var scopes = Q.normalizeScopes(st.edit && st.edit.scopes);
    if (!scopes.length) { st.err = 'Elige al menos un dato.'; return paint(); }
    st.busy = true; st.err = ''; st.msg = ''; paint();
    if (st.demo) {
      st.invite = { code: Math.random().toString(36).replace(/[^2-9a-hjkmnp-z]/g, '').padEnd(10, 'k').slice(0, 10), scopes: scopes, created_at: new Date().toISOString(), joined: 0 };
    } else {
      var r = await st.sb.rpc('create_care_invite', { p_scopes: scopes });
      if (r.error) { console.warn('create_care_invite', r.error); st.busy = false; st.err = 'No se pudo crear el link. Intenta de nuevo en un momento.'; return paint(); }
      st.invite = { code: r.data, scopes: scopes, created_at: new Date().toISOString(), joined: 0 };
    }
    st.busy = false; st.edit = null; st.open = true; st.msg = 'Link listo. Cópialo o mándalo por WhatsApp.'; paint();
  }
  async function revoke() {
    if (!window.confirm('¿Desactivar el link? Nadie más podrá sumarse con él. Quienes ya se sumaron siguen igual.')) return;
    if (!st.demo) {
      var r = await st.sb.rpc('revoke_care_invite');
      if (r.error) { console.warn('revoke_care_invite', r.error); st.err = 'No se pudo desactivar. Intenta de nuevo.'; return paint(); }
    }
    st.invite = null; st.edit = null; st.msg = 'Link desactivado.'; st.err = ''; paint();
  }
  function copy() {
    var el = document.getElementById('inv_url'); if (!el) return;
    var done = function () { st.msg = 'Link copiado.'; st.err = ''; paint(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(el.value).then(done, function () { el.select(); document.execCommand('copy'); done(); });
    else { el.select(); document.execCommand('copy'); done(); }
  }

  root.SizigiaInvitar = Object.assign({}, core, {
    // opts: { sb, demo, origin, emptyPanel (true si el panel no tiene personas: la tarjeta parte abierta), demoPlan ('pausa' | 'lleno', solo demo) }
    mount: function (opts) {
      st.sb = opts.sb || null; st.demo = !!opts.demo; st.origin = opts.origin || ''; st.emptyPanel = !!opts.emptyPanel;
      if (root.SizigiaLimites) root.SizigiaLimites.mount({ sb: st.sb, demo: st.demo, demoKind: opts.demoPlan, onChange: paint });
    },
    html: html, create: create, revoke: revoke, copy: copy,
    edit: function () { st.edit = { scopes: st.invite ? Q.normalizeScopes(st.invite.scopes) : DEFAULT_SCOPES.slice() }; st.msg = ''; st.err = ''; st.open = true; paint(); },
    cancel: function () { st.edit = null; st.err = ''; paint(); },
    toggle: function (el) { var k = el.value, s = st.edit.scopes; st.edit.scopes = el.checked ? Q.normalizeScopes(s.concat([k])) : s.filter(function (x) { return x !== k; }); },
    setOpen: function (v) { if (st.open !== v) { st.open = v; } }
  });
})(typeof window !== 'undefined' ? window : globalThis);
