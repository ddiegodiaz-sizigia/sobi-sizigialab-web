/* Programas base de Tok (puerta 2): 3 programas de 3 a 4 semanas que suben un paso por semana.
   Contenido: doc "Tok: lo que necesitamos de Manuel", sección 5 (BORRADOR hasta que Manuel lo firme).
   Interruptor por programa: signed. Sin firma, un programa solo se ve en ?demo=1 (visible()).
   Decisiones de Diego (02-12): Tok recomienda uno (objetivo 1 y pilares más bajos) y la persona puede elegir otro o ninguno;
   tarjeta en Hoy; avance por calendario; un hábito fijo por programa ("Paso de la semana: …") que reemplaza al hábito
   de inicio del mismo pilar; al terminar, semana 1 contra la última con lo que ya registra.
   Guardado: tabla program_enrollments, funciones start_program y end_program (20261210_programas_base.sql).
   Listas sincronizadas con esa migración (id, semanas, hábito, hábito que reemplaza). Prueba: tests/programas.test.mjs. */
(function (root) {
  'use strict';
  var Plan = root.TokPlan || (typeof require === 'function' ? require('./plan.js') : null);
  var MAX_HABITS = 8;
  var DISCLAIMER = Plan.DISCLAIMER;
  var REFER = 'Esto conviene verlo con un profesional.';

  // replaces: hábito de inicio (PILLARS[].short) que deja el registro mientras dura el programa.
  var PROGRAMS = [
    { id: 'sueno21', title: 'Sueño en 21 días', pillar: 'sueno', weeks: 3, version: 1, signed: false,
      habit: 'Paso de la semana: sueño', goals: ['dormir', 'energia'],
      forWho: 'Para quien duerme poco o a horas distintas y despierta cansado.',
      steps: [
        { title: 'Horario', text: 'Despierta a la misma hora los 7 días (más o menos 30 min) y toma 10 min de luz natural antes de las 10:00.' },
        { title: 'Bajar revoluciones', text: 'Suma a lo anterior: cafeína solo antes de las 14:00, última comida 2 a 3 h antes de dormir y 30 min sin pantallas antes de acostarte.' },
        { title: 'Dormitorio y alcohol', text: 'Suma: pieza oscura y fresca, al menos 4 noches sin alcohol, y si a los 20 min no te duermes, levántate y vuelve a la cama cuando tengas sueño.' }
      ],
      refer: 'Si roncas con pausas al respirar, te quedas dormido manejando o llevas más de 3 meses con insomnio: ' + REFER.toLowerCase(),
      compare: ['sleep', 'energy'] },
    { id: 'fuerza40', title: 'Fuerza y proteína 40+', pillar: 'movimiento', weeks: 4, version: 1, signed: false,
      habit: 'Paso de la semana: fuerza', goals: ['fuerza', 'envejecer'],
      forWho: 'Para mayores de 40, o para quien quiere ganar fuerza o envejecer mejor y hoy se mueve poco. En casa y sin máquinas.',
      before: ['Enfermedad al corazón', 'Dolor en el pecho al hacer esfuerzo', 'Presión alta no controlada', 'Una lesión'],
      beforeText: 'Si tienes alguna de estas, consúltalo con tu médico antes de empezar.',
      steps: [
        { title: 'Partir', text: '2 sesiones de 20 min: sentarte y pararte de una silla, flexiones apoyado en una mesa, puente de glúteo, remo con mochila y plancha, 2 series. Proteína en el desayuno (huevo, yogur, quesillo).' },
        { title: 'Constancia', text: '2 sesiones de 3 series. Una porción de proteína del tamaño de tu palma en cada comida. Caminar 20 min, 3 días.' },
        { title: 'Subir carga', text: '3 sesiones, con más peso en la mochila o mancuernas. Caminar 20 min, 5 días.' },
        { title: 'Medir y seguir', text: '3 sesiones. Repite la prueba de la semana 1 (cuántas veces te paras de la silla en 30 s y cuántas flexiones haces) y te queda tu rutina para seguir.' }
      ],
      refer: null,
      compare: ['energy', 'sleep'] },
    { id: 'estres4', title: 'Estrés y recuperación', pillar: 'estres', weeks: 4, version: 1, signed: false,
      habit: 'Paso de la semana: estrés', goals: ['estres'],
      forWho: 'Para quien vive con mucho estrés o quiere manejarlo mejor.',
      steps: [
        { title: 'Una pausa al día', text: '10 min diarios de NSDR o respiración con exhalación larga, a la misma hora. Tu registro te pregunta tu estrés del 1 al 10: anótalo cada día.' },
        { title: 'Pausas en el trabajo', text: 'Suma: 5 min de pausa cada 90 min de trabajo y una caminata de 15 min al aire libre.' },
        { title: 'Cerrar el día', text: 'Suma: anota los 3 pendientes de mañana, corta trabajo y pantallas a una hora fija y ve a alguien de confianza una vez en la semana.' },
        { title: 'Tu propia rutina', text: 'Elige lo que te funcionó y déjalo fijo. Al terminar comparamos tu estrés con el de la semana 1.' }
      ],
      refer: 'Si tu estrés está en 8 o más durante 2 semanas, tu ánimo está bajo y no cede, o tienes ideas de hacerte daño: busca a un profesional. Si hay riesgo, llama al *4141 (línea de prevención del suicidio, gratis y 24 h) o al 131.',
      compare: ['stress', 'sleep'] }
  ];
  PROGRAMS.forEach(function (p) { p.replaces = Plan.pillar(p.pillar).short; });

  var METRICS = { sleep: { label: 'Sueño', unit: 'h', dec: true, better: 1 }, energy: { label: 'Energía', unit: '/10', better: 1 }, stress: { label: 'Estrés', unit: '/10', better: -1 } };

  function program(id) { for (var i = 0; i < PROGRAMS.length; i++) if (PROGRAMS[i].id === id) return PROGRAMS[i]; return null; }
  // Sin firma de Manuel, nadie lo ve fuera de la demo.
  function visible(opts) { var demo = !!(opts && opts.demo); return PROGRAMS.filter(function (p) { return p.signed || demo; }); }
  function signature(p) { return p.signed ? 'Programa revisado y firmado por ' + Plan.SIGNED_BY + ' · versión ' + p.version : 'Borrador · pendiente de revisión médica'; }

  function score(v) { return typeof v === 'number' && v >= 1 && v <= 5 && Math.floor(v) === v ? v : null; }

  // ¿A quién va dirigido? a: { goals, pillars, birthYear, now }. Devuelve el motivo o null.
  function fits(p, a) {
    a = a || {};
    var goals = a.goals || [], px = a.pillars || {}, s = score(px[p.pillar]);
    var byGoal = goals.some(function (g) { return p.goals.indexOf(g) >= 0; });
    if (p.id === 'fuerza40') {
      var age = a.birthYear ? new Date(a.now || Date.now()).getFullYear() - a.birthYear : null;
      if (age != null && age >= 40) return 'edad';
      // "con movimiento 1 a 3"; sin pilares (no aceptó el consentimiento) basta el objetivo.
      if (byGoal && (s == null || s <= 3)) return 'objetivo';
      return null;
    }
    if (s != null && s <= 2) return 'pilar';
    return byGoal ? 'objetivo' : null;
  }

  // Recomendación: manda el objetivo 1 (luego 2 y 3); si ningún objetivo define, el pilar más bajo; al final, la edad.
  function recommend(a, list) {
    a = a || {};
    list = list || PROGRAMS;
    var ok = list.filter(function (p) { return fits(p, a); });
    if (!ok.length) return null;
    var goals = a.goals || [];
    for (var g = 0; g < goals.length; g++) for (var i = 0; i < ok.length; i++) if (ok[i].goals.indexOf(goals[g]) >= 0) return ok[i].id;
    var px = a.pillars || {}, byPillar = ok.filter(function (p) { return fits(p, a) === 'pilar'; })
      .sort(function (x, y) { return score(px[x.pillar]) - score(px[y.pillar]); });
    return (byPillar[0] || ok[0]).id;
  }

  function addDays(iso, n) { return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }

  // Avance solo por calendario: semana = días desde el inicio / 7. finished: ya pasaron todas las semanas.
  function weekInfo(startedOn, today, weeks) {
    var d = Math.max(0, daysBetween(startedOn, today)), total = weeks * 7;
    return { day: Math.min(d + 1, total), week: Math.min(Math.floor(d / 7) + 1, weeks), weeks: weeks, finished: d >= total, daysLeft: Math.max(0, total - d) };
  }

  function same(a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); }
  // Al empezar: sale el hábito de inicio del mismo pilar y entra el del programa (igual que start_program).
  function startHabits(current, p) {
    var replaced = null, out = [];
    (current || []).forEach(function (h) {
      if (same(h, p.replaces)) { replaced = h; return; }
      if (!same(h, p.habit)) out.push(h);
    });
    out.push(p.habit);
    return { habits: out, replaced: replaced, error: out.length > MAX_HABITS ? 'Ya tienes ' + MAX_HABITS + ' hábitos en tu registro: quita uno antes de empezar.' : null };
  }
  // Al terminar o dejarlo: sale el del programa; con keep vuelve el hábito de inicio del pilar (igual que end_program).
  function endHabits(current, p, keep) {
    var out = (current || []).filter(function (h) { return !same(h, p.habit); });
    if (keep && out.length < MAX_HABITS && !out.some(function (h) { return same(h, p.replaces); })) out.push(p.replaces);
    return out;
  }

  // Semana 1 contra la última. points: { sleep: [{iso, value}], energy: [...], stress: [...] }. Mínimo 2 registros en cada semana.
  function avg(pts, from, to) {
    var v = (pts || []).filter(function (x) { return x && x.value != null && !isNaN(x.value) && x.iso >= from && x.iso <= to; }).map(function (x) { return Number(x.value); });
    return v.length >= 2 ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : null;
  }
  function fmt(v, dec) { return (dec ? (Math.round(v * 10) / 10).toFixed(1) : String(Math.round(v * 10) / 10)).replace('.', ','); }
  function compare(p, points, startedOn) {
    var last0 = addDays(startedOn, (p.weeks - 1) * 7);
    return p.compare.map(function (m) {
      var M = METRICS[m], pts = (points || {})[m], a = avg(pts, startedOn, addDays(startedOn, 6)), b = avg(pts, last0, addDays(last0, 6));
      if (a == null || b == null) return { metric: m, label: M.label, first: a, last: b, text: M.label + ': faltan registros para comparar' };
      var d = b - a, word = Math.abs(d) < (M.dec ? 0.3 : 0.5) ? 'igual' : d > 0 ? 'subió' : 'bajó';
      var good = word !== 'igual' && (d > 0 ? 1 : -1) === M.better;
      return { metric: m, label: M.label, first: a, last: b, word: word, good: good,
        text: M.label + ': ' + fmt(a, M.dec) + ' → ' + fmt(b, M.dec) + (M.unit === 'h' ? ' h' : '') + (word === 'igual' ? ' (sin cambio)' : ' (' + word + ')') };
    });
  }

  // "Estrés de 8 o más durante 2 semanas" (programa de estrés): promedio de los últimos 14 días, con al menos 7 registros diarios o 2 semanales.
  function stressAlert(points, today, weekly) {
    var from = addDays(today, -13), v = (points || []).filter(function (x) { return x && x.value != null && x.iso >= from && x.iso <= today; }).map(function (x) { return Number(x.value); });
    if (v.length < (weekly ? 2 : 7)) return false;
    return v.reduce(function (s, x) { return s + x; }, 0) / v.length >= 8;
  }

  // Texto bajo el hábito en el registro diario.
  function habitHint(enr, today) {
    var p = enr && program(enr.program); if (!p) return '';
    var w = weekInfo(enr.started_on, today, p.weeks);
    return 'Semana ' + w.week + ': ' + p.steps[w.week - 1].title.toLowerCase();
  }

  /* ---------- HTML (puro: lo prueba tests/programas.test.mjs) ---------- */
  function E(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var A = 'TokProgramas.';
  function btn(label, call, primary) { return '<button type="button" class="pg-btn' + (primary ? ' on' : '') + '" onclick="' + A + call + '">' + E(label) + '</button>'; }
  function sign(p) { return '<p class="pg-sign' + (p.signed ? '' : ' draft') + '">' + E(signature(p)) + '</p>'; }
  function legal() { return '<p class="pg-legal">' + E(DISCLAIMER) + '</p>'; }

  function stepsHTML(p, current) {
    return '<ol class="pg-steps">' + p.steps.map(function (s, k) {
      return '<li class="' + (k + 1 === current ? 'now' : k + 1 < current ? 'past' : '') + '"><b>Semana ' + (k + 1) + ' · ' + E(s.title) + '</b>' + (current == null || k + 1 === current ? '<span>' + E(s.text) + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
  }

  // "Antes de partir" (Fuerza 40+).
  function beforeHTML(p) {
    return '<div class="pg-before"><b>Antes de partir</b><ul>' + p.before.map(function (b) { return '<li>' + E(b) + '</li>'; }).join('') + '</ul><p>' + E(p.beforeText) + '</p>' +
      btn('No tengo ninguna: empezar', "confirm('" + p.id + "')", true) + btn('Tengo alguna', "decline('" + p.id + "')") + '</div>';
  }

  // Lista para elegir. recId: recomendado (va primero). opts: { ack: id en "Antes de partir", declined: id, busy }
  function listHTML(list, recId, opts) {
    opts = opts || {};
    var ordered = list.slice().sort(function (x, y) { return (y.id === recId) - (x.id === recId); });
    return ordered.map(function (p) {
      var h = '<div class="pg-item">' + (p.id === recId ? '<span class="pg-tag">Te recomendamos</span>' : '') +
        '<h4>' + E(p.title) + ' <small>· ' + p.weeks + ' semanas</small></h4><p>' + E(p.forWho) + '</p>' + stepsHTML(p, null);
      if (opts.declined === p.id) h += '<div class="pg-refer"><b>' + E(p.beforeText) + '</b> Tus hábitos siguen igual.</div>';
      else if (opts.ack === p.id) h += beforeHTML(p);
      else h += btn(opts.busy ? 'Guardando…' : 'Empezar este programa', "start('" + p.id + "')", p.id === recId);
      return h + sign(p) + '</div>';
    }).join('');
  }

  // Tarjeta de Hoy con el programa activo. x: { today, compare, alert, confirmStop, busy, msg }
  function cardHTML(enr, x) {
    var p = program(enr.program); if (!p) return '';
    x = x || {};
    var w = weekInfo(enr.started_on, x.today, p.weeks), h = '<section class="pg-card">';
    h += '<div class="pg-eyebrow">Tu programa · ' + (w.finished ? 'terminado' : 'semana ' + w.week + ' de ' + p.weeks) + '</div><h3>' + E(p.title) + '</h3>';
    h += '<div class="pg-bar" aria-hidden="true"><i style="width:' + Math.round(100 * w.day / (p.weeks * 7)) + '%"></i></div>';
    if (w.finished) {
      h += '<p>Terminaste las ' + p.weeks + ' semanas. Así cambió lo que registraste entre la semana 1 y la última:</p><ul class="pg-cmp">' +
        (x.compare || []).map(function (c) { return '<li class="' + (c.good ? 'good' : '') + '">' + E(c.text) + '</li>'; }).join('') + '</ul>';
      h += btn('Seguir con mi hábito de ' + Plan.pillar(p.pillar).label.toLowerCase(), 'finish(true)', true) + btn('Terminar y ver otros programas', 'finish(false)');
    } else {
      var s = p.steps[w.week - 1];
      h += '<div class="pg-now"><b>Esta semana: ' + E(s.title) + '</b><p>' + E(s.text) + '</p><small>Márcalo en tu registro como “' + E(p.habit) + '”.</small></div>';
      if (p.refer) h += '<div class="pg-refer' + (x.alert ? ' strong' : '') + '">' + (x.alert ? '<b>Tu estrés lleva 2 semanas en 8 o más. ' + E(REFER) + '</b> ' : '') + E(p.refer) + '</div>';
      if (p.before) h += '<div class="pg-refer">' + E(p.beforeText) + '</div>';
      h += x.confirmStop
        ? '<div class="pg-stop">¿Dejar el programa? Tu registro vuelve a tu hábito de inicio. ' + btn('Sí, dejarlo', 'stop(true)') + btn('Seguir', 'stop(false)', true) + '</div>'
        : '<button type="button" class="pg-link" onclick="' + A + 'askStop()">Dejar el programa</button>';
    }
    if (x.msg) h += '<p class="pg-err">' + E(x.msg) + '</p>';
    return h + sign(p) + legal() + '</section>';
  }

  var CSS = '.pg-card,.pg-pick{background:var(--paper,#fff);border:1px solid var(--line,#e5e0d5);border-radius:16px;padding:18px;margin:16px 0}' +
    '.pg-eyebrow{font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted,#6b6557)}.pg-card h3,.pg-pick h3{font-family:Georgia,"Times New Roman",serif;font-weight:400;font-size:22px;margin:6px 0 10px}' +
    '.pg-bar{height:6px;border-radius:3px;background:var(--line,#e5e0d5);overflow:hidden;margin-bottom:12px}.pg-bar i{display:block;height:100%;background:var(--accent,#2F4A2C)}' +
    '.pg-now{background:var(--canvas,#f6f3ec);border-radius:12px;padding:12px 14px;margin-bottom:10px}.pg-now p{margin:6px 0;font-size:16px;line-height:1.45}.pg-now small{color:var(--muted,#6b6557)}' +
    '.pg-refer{font-size:14.5px;line-height:1.45;border-left:3px solid #B8862B;padding:6px 10px;margin:10px 0}.pg-refer.strong{background:var(--amber-bg,#fdf3df)}' +
    '.pg-sign{font-size:13px;color:var(--muted,#6b6557);margin:12px 0 2px}.pg-sign.draft{color:#92400e;font-weight:600}.pg-legal{font-size:12.5px;color:var(--muted,#6b6557);margin:2px 0 0}' +
    '.pg-btn{border:1px solid var(--line,#e5e0d5);background:var(--paper,#fff);border-radius:999px;padding:9px 14px;font-size:15px;cursor:pointer;font-family:inherit;margin:8px 8px 0 0;color:inherit}' +
    '.pg-btn.on{background:var(--accent,#2F4A2C);border-color:var(--accent,#2F4A2C);color:#fff}.pg-link{border:none;background:none;color:var(--muted,#6b6557);text-decoration:underline;cursor:pointer;padding:6px 0;font-size:14px;font-family:inherit}' +
    '.pg-item{border-top:1px solid var(--line,#e5e0d5);padding:14px 0}.pg-item:first-of-type{border-top:none}.pg-item h4{margin:4px 0;font-size:17px}.pg-item h4 small{font-weight:400;color:var(--muted,#6b6557)}.pg-item>p{margin:4px 0 8px;font-size:15px}' +
    '.pg-tag{display:inline-block;font-size:12px;font-weight:700;background:var(--green-bg,#e8efe4);color:#2F4A2C;border-radius:999px;padding:2px 9px}' +
    '.pg-steps{margin:6px 0;padding-left:18px;font-size:14.5px;line-height:1.4}.pg-steps li{margin:4px 0}.pg-steps li span{display:block}.pg-steps li.past{color:var(--muted,#6b6557)}' +
    '.pg-before{background:var(--canvas,#f6f3ec);border-radius:12px;padding:12px 14px;margin-top:8px;font-size:15px}.pg-before ul{margin:6px 0;padding-left:18px}' +
    '.pg-cmp{padding-left:18px;font-size:15.5px}.pg-cmp li.good{font-weight:600}.pg-stop{font-size:15px;margin-top:8px}.pg-err{color:#A13D2D;font-size:14px}';

  var core = { PROGRAMS: PROGRAMS, METRICS: METRICS, MAX_HABITS: MAX_HABITS, REFER: REFER, program: program, visible: visible, signature: signature, fits: fits, recommend: recommend,
    weekInfo: weekInfo, startHabits: startHabits, endHabits: endHabits, compare: compare, stressAlert: stressAlert, habitHint: habitHint,
    listHTML: listHTML, cardHTML: cardHTML, beforeHTML: beforeHTML, CSS: CSS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  /* ---------- Pantalla Hoy (rueda_final.html; usa sus globals: state, supabaseClient, currentPatientId, isDemoMode, render, todayISO, athleteLogs) ---------- */
  var ui = { pid: undefined, loading: false, loaded: false, active: null, answers: null, pick: false, ack: null, declined: null, confirmStop: false, busy: false, msg: '' };
  function demo() { return typeof isDemoMode !== 'undefined' && isDemoMode; }
  function today() { return typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10); }
  function ensureCss() { if (!document.getElementById('pg-css')) { var s = document.createElement('style'); s.id = 'pg-css'; s.textContent = CSS; document.head.appendChild(s); } }
  function repaint() { if (typeof render === 'function') render(); }
  function setHabits(habits) {
    var R = root.SizigiaRegistro, s = R ? R.settings() : { mode: 'deportivo', frequency: 'diaria' };
    state.logSettings = Object.assign({}, state.logSettings || {}, { mode: s.mode, frequency: s.frequency, habits: habits });
  }
  function habitsNow() { var R = root.SizigiaRegistro; return R ? (R.settings().habits || []).slice() : ((state.logSettings || {}).habits || []).slice(); }

  function load() {
    var pid = demo() ? 'demo' : (typeof currentPatientId !== 'undefined' ? currentPatientId : null);
    if (ui.pid === pid && (ui.loaded || ui.loading)) return;
    ui = { pid: pid, loading: false, loaded: false, active: null, answers: null, pick: false, ack: null, declined: null, confirmStop: false, busy: false, msg: '' };
    if (!pid) return;
    if (pid === 'demo') {
      // Demo: Sueño en 21 días, semana 2, con el hábito ya en el registro.
      var p = program('sueno21'), st = startHabits(habitsNow(), p);
      ui.active = { program: p.id, version: p.version, started_on: addDays(today(), -9), status: 'activo', habit: p.habit, replaced_habit: st.replaced };
      setHabits(st.habits);
      ui.answers = { goals: ['dormir', 'energia'], pillars: { sueno: 2, estres: 3, movimiento: 3 } };
      ui.loaded = true; return;
    }
    ui.loading = true;
    Promise.all([
      supabaseClient.from('program_enrollments').select('program,version,started_on,status,habit,replaced_habit').eq('status', 'activo').limit(1),
      supabaseClient.from('onboarding_responses').select('goals,pillars').limit(1)
    ]).then(function (r) {
      if (ui.pid !== pid) return;
      ui.loading = false; ui.loaded = true;
      ui.active = r[0].data && r[0].data[0] || null;
      ui.answers = r[1].data && r[1].data[0] || null;
      repaint();
    }, function () { ui.loading = false; ui.loaded = true; });
  }

  function points() {
    var R = root.SizigiaRegistro;
    if (R && R.isComun()) return { sleep: R.trendPoints('sleep'), energy: R.trendPoints('energy'), stress: R.trendPoints('stress') };
    var logs = typeof athleteLogs === 'function' ? athleteLogs() : {}, pick = function (k) { return Object.keys(logs).map(function (iso) { var v = logs[iso][k]; return v == null || v === '' ? null : { iso: iso, value: Number(v) }; }).filter(Boolean); };
    return { sleep: pick('sleep_hours'), energy: [], stress: pick('stress') };
  }

  // Lo que se pinta en Hoy: el programa activo, o la lista si hay programas visibles y la persona no tiene uno.
  function hoyCard() {
    var list = visible({ demo: demo() });
    if (!list.length) return ''; // ninguno firmado: no se consulta nada ni se muestra nada
    load(); if (!ui.loaded) return '';
    ensureCss();
    if (ui.active) {
      var p = program(ui.active.program); if (!p) return '';
      var w = weekInfo(ui.active.started_on, today(), p.weeks), pts = points(), R = root.SizigiaRegistro;
      return cardHTML(ui.active, { today: today(), compare: w.finished ? compare(p, pts, ui.active.started_on) : null,
        alert: p.id === 'estres4' && stressAlert(pts.stress, today(), !!(R && R.isComun() && R.settings().frequency === 'semanal')),
        confirmStop: ui.confirmStop, busy: ui.busy, msg: ui.msg });
    }
    if (!list.length) return '';
    var a = ui.answers || {}, prof = state.profile || {};
    var rec = recommend({ goals: a.goals || [], pillars: a.pillars || {}, birthYear: Number(prof.birthYear || prof.birth_year) || null }, list);
    if (!ui.pick) return '<section class="pg-pick"><div class="pg-eyebrow">Programas de 3 a 4 semanas</div><h3>' + (rec ? 'Te recomendamos ' + E(program(rec).title) : 'Un paso por semana, con tu registro') + '</h3>' +
      '<p>' + E(rec ? program(rec).forWho : 'Programas cortos que suben un paso por semana. Lo marcas en tu registro diario.') + '</p>' + btn('Ver programas', 'pickOpen(true)', true) + '</section>';
    return '<section class="pg-pick"><div class="pg-eyebrow">Programas</div><h3>Elige uno, o sigue solo con tus hábitos</h3>' +
      listHTML(list, rec, { ack: ui.ack, declined: ui.declined, busy: ui.busy }) + (ui.msg ? '<p class="pg-err">' + E(ui.msg) + '</p>' : '') +
      '<button type="button" class="pg-link" onclick="' + A + 'pickOpen(false)">Cerrar</button>' + legal() + '</section>';
  }

  function err(e) {
    var m = String(e && e.message || e || '');
    if (/maximo 8/.test(m)) return 'Ya tienes 8 hábitos en tu registro: quita uno en Mi registro y perfil antes de empezar.';
    if (/ya tienes/.test(m)) return 'Ya tienes un programa activo.';
    return 'No se pudo guardar. Intenta de nuevo en un momento.';
  }
  function start(id, ack) {
    var p = program(id); if (!p || ui.busy) return;
    if (p.before && !ack) { ui.ack = id; ui.declined = null; return repaint(); }
    ui.msg = '';
    if (demo()) {
      var st = startHabits(habitsNow(), p); if (st.error) { ui.msg = st.error; return repaint(); }
      setHabits(st.habits);
      ui.active = { program: id, version: p.version, started_on: today(), status: 'activo', habit: p.habit, replaced_habit: st.replaced };
      ui.pick = false; ui.ack = null; return repaint();
    }
    var replaced = startHabits(habitsNow(), p).replaced;
    ui.busy = true; repaint();
    supabaseClient.rpc('start_program', { p_program: id, p_ack: !!ack }).then(function (r) {
      ui.busy = false;
      if (r.error) { ui.msg = err(r.error); return repaint(); }
      setHabits(r.data || []);
      ui.active = { program: id, version: p.version, started_on: today(), status: 'activo', habit: p.habit, replaced_habit: replaced };
      ui.pick = false; ui.ack = null; repaint();
    });
  }
  function end(status, keep) {
    var p = ui.active && program(ui.active.program); if (!p || ui.busy) return;
    ui.msg = '';
    if (demo()) { setHabits(endHabits(habitsNow(), p, keep)); ui.active = null; ui.confirmStop = false; ui.pick = !keep; return repaint(); }
    ui.busy = true; repaint();
    supabaseClient.rpc('end_program', { p_status: status, p_keep: !!keep }).then(function (r) {
      ui.busy = false;
      if (r.error) { ui.msg = err(r.error); return repaint(); }
      setHabits(r.data || []); ui.active = null; ui.confirmStop = false; ui.pick = status === 'terminado' && !keep; repaint();
    });
  }

  root.TokProgramas = Object.assign({}, core, {
    hoyCard: hoyCard,
    hint: function (habit) { return ui.active && same(habit, ui.active.habit) ? habitHint(ui.active, today()) : ''; },
    pickOpen: function (v) { ui.pick = !!v; ui.ack = null; ui.declined = null; ui.msg = ''; repaint(); },
    start: function (id) { start(id, false); },
    confirm: function (id) { start(id, true); },
    decline: function (id) { ui.ack = null; ui.declined = id; repaint(); },
    askStop: function () { ui.confirmStop = true; repaint(); },
    // Dejarlo: vuelve el hábito de inicio solo si el programa lo había reemplazado.
    stop: function (yes) { if (!yes) { ui.confirmStop = false; return repaint(); } end('dejado', !!ui.active.replaced_habit); },
    finish: function (keep) { end('terminado', keep); }
  });
})(typeof window !== 'undefined' ? window : globalThis);
