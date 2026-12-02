// Límites por plan del profesional (sin cobro todavía). Decisión de Diego del 02-12: Gratis 2 personas para siempre;
// planes de 15, 30, 50, 100 y "Pro +" sin tope. Cuentan las personas que llegaron solas; las de una organización no.
// Si el plan baja, las personas quedan en pausa y el profesional elige a quién mantener dentro del tope.
// Backend: supabase/migrations/20261209_limites_plan.sql (my_plan, plan_paused_people, restore_plan_link).
// La tarjeta "Invitar personas" (invitar.js) muestra este bloque. Núcleo puro exportado para Node (tests/limites.test.mjs).
(function (root) {
  'use strict';
  // Mismo catálogo que la tabla plans (la prueba compara). max null = sin tope.
  var PLANS = [
    { code: 'gratis', name: 'Gratis', max: 2 }, { code: 'p15', name: 'Pro 15', max: 15 }, { code: 'p30', name: 'Pro 30', max: 30 },
    { code: 'p50', name: 'Pro 50', max: 50 }, { code: 'p100', name: 'Pro 100', max: 100 }, { code: 'pmas', name: 'Pro +', max: null }
  ];
  var CONTACT = 'tok.html#acceso';

  // ---------- Núcleo puro ----------
  function n(x) { return Math.max(0, Number(x) || 0); }
  function personas(k) { return k === 1 ? '1 persona' : k + ' personas'; }
  // plan: fila de my_plan() { plan, name, max_people, people, paused }
  function free(plan) { return !plan || plan.max_people == null ? null : Math.max(0, n(plan.max_people) - n(plan.people)); }
  function level(plan) {
    if (!plan) return 'ok';
    if (n(plan.paused) > 0) return 'paused';
    if (plan.max_people == null) return 'ok';
    if (n(plan.people) >= n(plan.max_people)) return 'full';
    return n(plan.people) >= Math.ceil(n(plan.max_people) * 0.8) ? 'near' : 'ok';
  }
  function planLine(plan) {
    if (!plan) return '';
    return (plan.max_people == null ? personas(n(plan.people)) : n(plan.people) + ' de ' + personas(n(plan.max_people))) + ' · plan ' + plan.name;
  }
  function fullText(plan) {
    return 'Llegaste a ' + n(plan.people) + ' de ' + personas(n(plan.max_people)) + ' de tu plan ' + plan.name + '. Nadie más puede sumarse con tu link. ' +
      'Las personas que llegan por una organización no cuentan. Para hacer espacio, quita a alguien de tu panel o escríbenos para subir de plan.';
  }
  function pausedText(plan) {
    var f = free(plan), p = n(plan.paused);
    return (p === 1 ? '1 persona quedó en pausa' : p + ' personas quedaron en pausa') + ' porque tu plan cambió a ' + plan.name + ', y dejaste de ver sus datos. ' +
      (f == null ? 'Puedes mantener a todas.' : f === 0 ? 'Tu plan está lleno: para mantener a alguien, primero quita a otra persona de tu panel.' : 'Puedes mantener a ' + personas(f) + ' más.') + ' Tienes 90 días para elegir; después, la persona tendría que invitarte de nuevo.';
  }
  // Mensaje de la persona cuando el profesional no tiene cupo (mi-equipo.js lo repite sin cargar este archivo).
  function noRoomText(name) { return name + ' no puede sumar más personas a su panel por ahora. No se compartió ningún dato tuyo. Avísale para que haga espacio y vuelve a abrir el link.'; }

  var core = { PLANS: PLANS, free: free, level: level, planLine: planLine, fullText: fullText, pausedText: pausedText, noRoomText: noRoomText };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  // ---------- Pantalla ----------
  var st = { sb: null, demo: false, loaded: false, loading: false, plan: null, paused: [], busy: null, msg: '', err: '', onChange: null };
  var E = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var css = '.lim{font-size:12.5px;line-height:1.5;border-radius:8px;padding:8px 10px;margin:0 0 10px;background:#f6f5f3}.lim.near{background:#fef3c7}.lim.full,.lim.paused{background:#fde8e8}' +
    '.lim b{font-size:13px}.lim a{color:inherit}.lim-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px dashed var(--line)}.lim-row small{color:var(--muted)}';
  function ensureCss() { if (!document.getElementById('limites-css')) { var s = document.createElement('style'); s.id = 'limites-css'; s.textContent = css; document.head.appendChild(s); } }
  // Repinta después de la llamada en curso (boxHTML se llama mientras invitar.js arma su HTML).
  function changed() { if (st.onChange) setTimeout(st.onChange, 0); }

  function demoState(kind) {
    if (kind === 'pausa') return { plan: { plan: 'gratis', name: 'Gratis', max_people: 2, people: 0, paused: 3 },
      paused: [{ patient_id: 'dp1', name: 'Ana Torres', scopes: ['semaforo', 'lesiones'] }, { patient_id: 'dp2', name: 'Benjamín Soto', scopes: ['semaforo'] }, { patient_id: 'dp3', name: 'Carla Núñez', scopes: ['semaforo', 'equipo'] }] };
    if (kind === 'lleno') return { plan: { plan: 'gratis', name: 'Gratis', max_people: 2, people: 2, paused: 0 }, paused: [] };
    return { plan: { plan: 'p15', name: 'Pro 15', max_people: 15, people: 12, paused: 0 }, paused: [] };
  }
  async function load() {
    if (st.loading || st.loaded) return;
    st.loading = true;
    if (st.demo) { var d = demoState(st.demoKind); st.plan = d.plan; st.paused = d.paused; }
    else {
      var r = await st.sb.rpc('my_plan');
      if (r.error) console.warn('my_plan', r.error); else st.plan = (r.data || [])[0] || null;
      if (st.plan && n(st.plan.paused) > 0) {
        var p = await st.sb.rpc('plan_paused_people');
        if (p.error) console.warn('plan_paused_people', p.error); else st.paused = p.data || [];
      } else st.paused = [];
    }
    st.loading = false; st.loaded = true; changed();
  }
  function reload() { st.loaded = false; load(); }

  function scopesText(keys) {
    var I = root.SizigiaInvitar; return I && I.scopeLabels ? I.listText(I.scopeLabels(keys || [])) : '';
  }
  // Bloque dentro de la tarjeta "Invitar personas". Vacío mientras carga o si falla (el tope lo hace cumplir la base igual).
  function boxHTML() {
    ensureCss();
    if (!st.loaded) { load(); return ''; }
    var p = st.plan; if (!p) return '';
    var lv = level(p), f = free(p), h = '<div class="lim ' + lv + '" id="lim_box"><b>' + E(planLine(p)) + '</b>';
    if (lv === 'paused') {
      h += '<div>' + E(pausedText(p)) + '</div>';
      h += st.paused.map(function (x) {
        return '<div class="lim-row"><span>' + E(x.name) + ' <small>· ' + E(scopesText(x.scopes)) + '</small></span><button class="btn" style="font-size:12px;padding:5px 10px"' +
          (st.busy || f === 0 ? ' disabled' : '') + ' onclick="SizigiaLimites.keep(\'' + E(x.patient_id) + '\')">' + (st.busy === x.patient_id ? 'Guardando…' : 'Mantener') + '</button></div>';
      }).join('');
      h += '<div style="margin-top:6px"><a href="' + CONTACT + '" target="_blank" rel="noopener">Escríbenos para subir de plan</a></div>';
    } else if (lv === 'full') {
      h += '<div>' + E(fullText(p)) + ' <a href="' + CONTACT + '" target="_blank" rel="noopener">Escríbenos</a></div>';
    } else if (lv === 'near') {
      h += '<div>Te ' + (f === 1 ? 'queda 1 cupo' : 'quedan ' + f + ' cupos') + '. Las personas que llegan por una organización no cuentan.</div>';
    }
    if (st.msg) h += '<div class="inv-ok">' + E(st.msg) + '</div>';
    if (st.err) h += '<div class="inv-err">' + E(st.err) + '</div>';
    return h + '</div>';
  }
  // Resumen corto para la línea plegada de la tarjeta.
  function summary() { if (!st.loaded) load(); return st.plan ? planLine(st.plan) : ''; }

  async function keep(id) {
    var x = st.paused.filter(function (r) { return r.patient_id === id; })[0]; if (!x || st.busy) return;
    st.busy = id; st.msg = ''; st.err = ''; changed();
    if (!st.demo) {
      var r = await st.sb.rpc('restore_plan_link', { p_patient: id });
      if (r.error) {
        console.warn('restore_plan_link', r.error); st.busy = null;
        st.err = /cupo lleno/.test(r.error.message) ? 'Ya no te quedan cupos en tu plan.' : /sin pausa/.test(r.error.message) ? x.name + ' ya no está en pausa: puede que haya decidido no volver a compartir.' : 'No se pudo guardar. Intenta de nuevo en un momento.';
        return changed();
      }
    }
    st.paused = st.paused.filter(function (r) { return r.patient_id !== id; });
    st.plan.people = n(st.plan.people) + 1; st.plan.paused = n(st.plan.paused) - 1; st.busy = null;
    st.msg = x.name + ' sigue en tu panel.' + (st.demo ? '' : ' Recarga para ver sus datos.'); changed();
  }

  root.SizigiaLimites = Object.assign({}, core, {
    // opts: { sb, demo, demoKind ('pausa' | 'lleno' | otro), onChange (repinta la tarjeta) }
    mount: function (opts) { st.sb = opts.sb || null; st.demo = !!opts.demo; st.demoKind = opts.demoKind || ''; st.onChange = opts.onChange || null; st.loaded = false; },
    boxHTML: boxHTML, summary: summary, keep: keep, reload: reload, state: function () { return st.plan; },
    // Quitar a alguien libera un cupo (panel-coach.js lo avisa).
    released: function () { if (st.plan && !st.demo) reload(); else if (st.plan) { st.plan.people = Math.max(0, n(st.plan.people) - 1); changed(); } }
  });
})(typeof window !== 'undefined' ? window : globalThis);
