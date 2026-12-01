/* Perfil de la persona: año de nacimiento, sexo, país, objetivo principal, actividad física actual y cómo entrena. Los seis son obligatorios.
   "¿Cómo entrenas hoy?" (training) define el mundo del semáforo: 'competitivo' = deportista; 'salud' o 'poco' = público general (world()).
   Tarjeta "Completa tu perfil" (Resumen y Hoy > Mi equipo > Mi registro y perfil). Se conecta desde persona.js (profileCard) y hoy.js (missing).
   Usa los globals de rueda_final.html (state, supabaseClient, currentPatientId, isDemoMode, render, saveState).
   Sexo y ciclo ya venían en state.profile; el resto se lee de patients una vez por sesión.
   Migraciones: supabase/migrations/20261201_perfil.sql y 20261203_registro_unico.sql (set_my_profile_v3). Prueba: tests/perfil.test.mjs.
   Consentimiento de salud del onboarding (20261204_onboarding.sql): si está vigente, la tarjeta ofrece retirarlo (withdraw_health_consent borra los pilares). */
(function (root) {
  'use strict';
  var SEXES = [['femenino', 'Femenino'], ['masculino', 'Masculino'], ['no_indica', 'Prefiero no decirlo']];
  var GOALS = [['rendimiento', 'Rendir mejor en mi deporte'], ['bajar_grasa', 'Bajar grasa'], ['ganar_musculo', 'Ganar músculo'],
    ['energia_sueno', 'Más energía y mejor sueño'], ['estres', 'Manejar el estrés'], ['lesion', 'Recuperarme de una lesión'], ['salud_general', 'Cuidar mi salud en general']];
  var ACTIVITY = [['nada', 'No hago actividad física'], ['1_2', '1 a 2 días por semana'], ['3_4', '3 a 4 días por semana'], ['5_mas', '5 o más días por semana']];
  var TRAINING = [['competitivo', 'Compito o entreno con un plan y un entrenador'], ['salud', 'Entreno por mi cuenta, por salud'], ['poco', 'Entreno poco o nada']];
  // Mundo del semáforo. Sin dato = deportista, como era antes de la pregunta.
  function world(training) { return training === 'salud' || training === 'poco' ? 'general' : 'deportista'; }
  // ISO 3166-1 alfa-2 (sin territorios deshabitados). Los nombres salen del navegador en español (Intl.DisplayNames).
  var COUNTRY_CODES = ('AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ ' +
    'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP ' +
    'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ ' +
    'OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
    'UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' ');
  var MIN_YEAR = 1920;
  var ERRORS = {
    'sexo invalido': 'Elige tu sexo (puede ser "Prefiero no decirlo").',
    'año invalido': 'Elige tu año de nacimiento.',
    'pais invalido': 'Elige el país donde vives.',
    'objetivo invalido': 'Elige tu objetivo principal.',
    'actividad invalida': 'Elige tu actividad física actual.',
    'entrenamiento invalido': 'Elige cómo entrenas hoy.'
  };
  var FIELDS = [['birthYear', 'año invalido'], ['sex', 'sexo invalido'], ['country', 'pais invalido'], ['goal', 'objetivo invalido'], ['activity', 'actividad invalida'], ['training', 'entrenamiento invalido']];

  function E(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function has(list, v) { return list.some(function (x) { return x[0] === v; }); }
  function label(list, v) { for (var i = 0; i < list.length; i++) if (list[i][0] === v) return list[i][1]; return ''; }

  // Años elegibles, del más reciente al más antiguo (hasta 10 años atrás: nadie se registra con menos).
  function years(now) { var y = (now || new Date()).getFullYear() - 10, out = []; for (; y >= MIN_YEAR; y--) out.push(y); return out; }

  // Países en español, Chile primero y el resto por nombre.
  var namesCache = null;
  function countryName(code) {
    try { if (!namesCache) namesCache = new Intl.DisplayNames(['es'], { type: 'region' }); return namesCache.of(code) || code; } catch (e) { return code; }
  }
  function countries() {
    var rest = COUNTRY_CODES.filter(function (c) { return c !== 'CL'; }).map(function (c) { return [c, countryName(c)]; })
      .sort(function (a, b) { return a[1].localeCompare(b[1], 'es'); });
    return [['CL', countryName('CL')]].concat(rest);
  }

  // Valida el perfil completo. Devuelve el primer error (texto para la persona) o ''.
  function validate(p, now) {
    var y = Number(p.birthYear), maxY = (now || new Date()).getFullYear();
    if (!(y >= MIN_YEAR && y <= maxY && Math.floor(y) === y)) return ERRORS['año invalido'];
    if (!has(SEXES, p.sex)) return ERRORS['sexo invalido'];
    if (COUNTRY_CODES.indexOf(p.country) < 0) return ERRORS['pais invalido'];
    if (!has(GOALS, p.goal)) return ERRORS['objetivo invalido'];
    if (!has(ACTIVITY, p.activity)) return ERRORS['actividad invalida'];
    if (!has(TRAINING, p.training)) return ERRORS['entrenamiento invalido'];
    return '';
  }
  function isComplete(p) { return !!p && validate(p) === ''; }
  function friendlyError(msg) {
    msg = String(msg || '');
    for (var k in ERRORS) if (msg.indexOf(k) !== -1) return ERRORS[k];
    return 'No se pudo guardar. Reintenta en un momento.';
  }

  function options(list, cur, placeholder) {
    return '<option value="">' + E(placeholder) + '</option>' + list.map(function (o) { return '<option value="' + E(o[0]) + '"' + (String(o[0]) === String(cur == null ? '' : cur) ? ' selected' : '') + '>' + E(o[1]) + '</option>'; }).join('');
  }
  var CSS = '.pf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px 14px;margin:10px 0}' +
    '.pf-grid label{display:flex;flex-direction:column;gap:4px;font-size:14px;color:var(--muted)}' +
    '.pf-grid select{border:1px solid var(--line);border-radius:8px;padding:7px 8px;font-family:inherit;font-size:15px;color:var(--ink);background:#fff}' +
    '.pf-sum{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:15px;margin:8px 0 12px}.pf-sum dt{color:var(--muted)}.pf-sum dd{margin:0}';

  // Formulario (puro, para pruebas). p: perfil actual; o: { msg, busy, canCancel }.
  function form(p, o) {
    o = o || {};
    var yrs = years().map(function (y) { return [y, String(y)]; });
    var h = '<div class="pf-grid">';
    h += '<label>Año de nacimiento<select id="pf_year">' + options(yrs, p.birthYear, 'Selecciona…') + '</select></label>';
    h += '<label>Sexo<select id="pf_sex">' + options(SEXES, p.sex, 'Selecciona…') + '</select></label>';
    h += '<label>País donde vives<select id="pf_country">' + options(countries(), p.country, 'Selecciona…') + '</select></label>';
    h += '<label>Objetivo principal<select id="pf_goal">' + options(GOALS, p.goal, 'Selecciona…') + '</select></label>';
    h += '<label>Actividad física actual<select id="pf_activity">' + options(ACTIVITY, p.activity, 'Selecciona…') + '</select></label>';
    h += '<label>¿Cómo entrenas hoy?<select id="pf_training">' + options(TRAINING, p.training, 'Selecciona…') + '</select>' +
      '<small style="font-size:12.5px">Si compites, tu semáforo también vigila la carga de entrenamiento.</small></label>';
    h += '</div>';
    h += '<div class="p-row"><label style="font-size:14.5px"><input type="checkbox" id="pf_cycle"' + (p.tracksCycle ? ' checked' : '') + '> Quiero llevar seguimiento de ciclo (con Femenino se activa solo)</label></div>';
    h += '<button class="btn small primary" onclick="SizigiaPerfil.save()"' + (o.busy ? ' disabled' : '') + '>' + (o.busy ? 'Guardando…' : 'Guardar') + '</button>';
    if (o.canCancel) h += ' <button class="btn small" onclick="SizigiaPerfil.edit(false)">Cancelar</button>';
    if (o.msg) h += '<div class="daycard-msg" style="color:#b91c1c">' + E(o.msg) + '</div>';
    return h;
  }
  function summary(p) {
    return '<dl class="pf-sum"><dt>Año de nacimiento</dt><dd>' + E(p.birthYear) + '</dd><dt>Sexo</dt><dd>' + E(label(SEXES, p.sex)) + '</dd>' +
      '<dt>País</dt><dd>' + E(countryName(p.country)) + '</dd><dt>Objetivo principal</dt><dd>' + E(label(GOALS, p.goal)) + '</dd>' +
      '<dt>Actividad física</dt><dd>' + E(label(ACTIVITY, p.activity)) + '</dd><dt>Cómo entrenas</dt><dd>' + E(label(TRAINING, p.training)) + '</dd></dl>';
  }

  // ---------- Pantalla (usa los globals de rueda_final.html) ----------
  // data/pid: lo leído de patients queda aquí, porque rueda_final.html reemplaza state (y state.profile) al terminar de cargar.
  var ui = { loaded: false, loading: false, editing: false, busy: false, msg: '', consent: false, data: null, pid: null };
  function prof() {
    if (!state.profile) state.profile = { sex: null, tracksCycle: false };
    return state.profile;
  }
  function ensureCss() {
    if (document.getElementById('perfil-css')) return;
    var s = document.createElement('style'); s.id = 'perfil-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  // Copia lo leído al state.profile vigente (puede ser un objeto nuevo si rueda_final.html recargó el estado).
  function apply() {
    var p = prof(), d = ui.data;
    if (!d || p.loadedFor === ui.pid) return;
    p.birthYear = d.birthYear; p.country = d.country; p.goal = d.goal; p.activity = d.activity; p.training = d.training; p.loadedFor = ui.pid;
  }
  // Lee de patients los campos que rueda_final.html no carga. Una vez por persona en sesión; en demo, valores de ejemplo.
  function load() {
    var p = prof();
    if (isDemoMode) {
      if (p.birthYear == null) { p.birthYear = 1990; p.country = 'CL'; p.goal = 'energia_sueno'; p.activity = '3_4'; p.training = 'competitivo'; }
      ui.loaded = true; return;
    }
    if (!currentPatientId) return; // todavía no se sabe quién es: no marcar como cargado
    if (ui.pid === currentPatientId && (ui.loaded || ui.loading)) { apply(); return; }
    var pid = ui.pid = currentPatientId; ui.loaded = false; ui.loading = true; ui.data = null;
    supabaseClient.from('patients').select('birth_year,country,goal,activity_level,training_style').eq('id', pid).maybeSingle().then(function (r) {
      if (ui.pid !== pid) return;
      ui.loading = false; ui.loaded = true;
      if (!r.error && r.data) ui.data = { birthYear: r.data.birth_year, country: r.data.country, goal: r.data.goal, activity: r.data.activity_level, training: r.data.training_style };
      else if (r.error) console.warn('perfil: no se pudo leer', r.error.message);
      apply(); render();
    });
    supabaseClient.from('health_consent_events').select('action').eq('patient_id', pid).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).then(function (r) {
      var was = ui.consent; ui.consent = !r.error && !!r.data && !!r.data[0] && r.data[0].action === 'accept';
      if (was !== ui.consent) render();
    });
  }
  function missing() { load(); return ui.loaded && !isComplete(prof()); }
  // Mundo del semáforo de la persona en sesión ('deportista' mientras no responda).
  function currentWorld() { load(); return world(prof().training); }

  function consentHTML() {
    if (!ui.consent) return '';
    return '<div class="card-sub" style="margin-top:14px">Nos diste permiso para guardar tus respuestas de salud del inicio (tus 6 pilares). Puedes retirarlo: se borran y tu plan sigue igual.</div>' +
      '<button type="button" class="btn small" onclick="SizigiaPerfil.withdrawConsent()">Retirar permiso y borrar</button>';
  }
  async function withdrawConsent() {
    if (!root.confirm || !root.confirm('¿Retirar el permiso? Se borran tus respuestas de salud del inicio (los 6 pilares). No se puede deshacer.')) return;
    if (!isDemoMode && currentPatientId) {
      var r = await supabaseClient.rpc('withdraw_health_consent');
      if (r.error) { ui.msg = 'No se pudo retirar el permiso. Reintenta en un momento.'; return render(); }
    }
    ui.consent = false; render();
  }

  // mode 'resumen': solo si falta algo (o el botón de ciclo, como antes). mode 'perfil': siempre (formulario o resumen con Editar).
  function card(mode) {
    ensureCss(); load();
    var p = prof();
    if (!ui.loaded) return '';
    var complete = isComplete(p);
    var cycleBtn = p.sex && p.sex !== 'femenino' && !p.tracksCycle ? '<button type="button" class="btn small" onclick="SizigiaPersona.enableCycle()">Activar seguimiento de ciclo</button>' : '';
    if (complete && !ui.editing) {
      if (mode !== 'perfil') return cycleBtn ? '<div style="font-size:14px;margin:0 0 16px">' + cycleBtn + '</div>' : '';
      return '<div class="card" style="margin-bottom:16px;"><h3>Mi perfil</h3><div class="card-sub">Solo lo ve tu equipo autorizado.</div>' + summary(p) +
        '<button class="btn small" onclick="SizigiaPerfil.edit(true)">Editar</button>' + (cycleBtn ? ' ' + cycleBtn : '') + consentHTML() + '</div>';
    }
    var h = '<div class="card" style="margin-bottom:16px;' + (complete ? '' : 'border-left:3px solid var(--gold);') + '"><h3>' + (complete ? 'Editar mi perfil' : 'Completa tu perfil') + '</h3>';
    h += '<div class="card-sub">Seis datos, menos de un minuto. Ajustan tus referencias clínicas, tu semáforo y lo que te mostramos. Solo lo ve tu equipo autorizado.</div>';
    return h + form(p, { msg: ui.msg, busy: ui.busy, canCancel: complete }) + (mode === 'perfil' ? consentHTML() : '') + '</div>';
  }
  function edit(on) { ui.editing = !!on; ui.msg = ''; render(); }
  function read() {
    var v = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    var cyc = document.getElementById('pf_cycle');
    return { birthYear: v('pf_year') ? Number(v('pf_year')) : null, sex: v('pf_sex'), country: v('pf_country'), goal: v('pf_goal'), activity: v('pf_activity'), training: v('pf_training'),
      tracksCycle: !!(cyc && cyc.checked) };
  }
  async function save() {
    var n = read(), err = validate(n);
    if (err) { ui.msg = err; return render(); }
    ui.msg = ''; ui.busy = true; render();
    var tracks = n.tracksCycle || n.sex === 'femenino';
    if (!isDemoMode && currentPatientId) {
      var r = await supabaseClient.rpc('set_my_profile_v3', { p_sex: n.sex, p_tracks_cycle: tracks, p_birth_year: n.birthYear, p_country: n.country, p_goal: n.goal, p_activity_level: n.activity, p_training_style: n.training });
      ui.busy = false;
      if (r.error) { ui.msg = friendlyError(r.error.message); return render(); }
    }
    ui.busy = false; ui.editing = false;
    var p = prof();
    p.sex = n.sex; p.tracksCycle = tracks; p.birthYear = n.birthYear; p.country = n.country; p.goal = n.goal; p.activity = n.activity; p.training = n.training;
    if (!isDemoMode) { ui.data = { birthYear: n.birthYear, country: n.country, goal: n.goal, activity: n.activity, training: n.training }; p.loadedFor = ui.pid; }
    saveState(); render();
  }

  var api = {
    SEXES: SEXES, GOALS: GOALS, ACTIVITY: ACTIVITY, TRAINING: TRAINING, world: world, COUNTRY_CODES: COUNTRY_CODES, MIN_YEAR: MIN_YEAR,
    years: years, countries: countries, countryName: countryName, validate: validate, isComplete: isComplete, friendlyError: friendlyError,
    form: form, summary: summary, card: card, missing: missing, currentWorld: currentWorld, edit: edit, save: save, withdrawConsent: withdrawConsent
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SizigiaPerfil = api;
})(typeof window !== 'undefined' ? window : this);
