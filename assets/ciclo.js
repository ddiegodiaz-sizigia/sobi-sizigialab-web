// Ciclo menstrual: núcleo puro (períodos, duración habitual, síntomas). Lo usa la ficha del profesional
// (assets/ficha-profesional.js, pestaña Ciclo con patient_ciclo, migración 20261214). Mismas cuentas que la tarjeta
// de la persona en persona.js (periodStarts, cycleInfo). Informativo: describe lo registrado, sin veredicto clínico.
// Exportado para Node (tests/ciclo.test.mjs).
(function (root) {
  'use strict';
  var FLOW = { 1: 'Escaso', 2: 'Moderado', 3: 'Abundante' };

  function addDays(iso, n) { return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  // Lista de filas de cycle_logs → mapa por fecha.
  function byDate(logs) { var m = {}; (logs || []).forEach(function (l) { if (l && l.log_date) m[l.log_date] = l; }); return m; }
  // Primer día de cada sangrado (el día anterior sin sangrado), en orden.
  function periodStarts(map) {
    return Object.keys(map).filter(function (d) { return map[d].bleeding; }).sort().filter(function (d) {
      var p = map[addDays(d, -1)]; return !(p && p.bleeding);
    });
  }
  // Períodos del más nuevo al más antiguo: inicio, días de sangrado seguidos y largo del ciclo (hasta el inicio siguiente).
  function periods(map) {
    var st = periodStarts(map);
    return st.map(function (s, i) {
      var n = 0; while (map[addDays(s, n)] && map[addDays(s, n)].bleeding) n++;
      return { start: s, bleedDays: n, length: i + 1 < st.length ? daysBetween(s, st[i + 1]) : null };
    }).reverse();
  }
  // Resumen para la ficha. today = ISO de hoy (fecha de Chile en la pantalla).
  function summary(logs, today, windowDays) {
    var map = byDate(logs), per = periods(map), w = windowDays || 90, from = addDays(today, -(w - 1));
    var lens = per.map(function (p) { return p.length; }).filter(function (x) { return x != null; });
    var last = per[0] || null, day = last ? daysBetween(last.start, today) + 1 : null;
    var counts = {}, logged = 0;
    Object.keys(map).forEach(function (d) {
      if (d < from || d > today) return;
      logged++;
      (map[d].symptoms || []).forEach(function (s) { counts[s] = (counts[s] || 0) + 1; });
    });
    var dates = Object.keys(map).sort();
    return {
      day: day && day > 0 && day <= 90 ? day : null,
      avg: lens.length ? Math.round(lens.reduce(function (a, b) { return a + b; }, 0) / lens.length) : null,
      min: lens.length ? Math.min.apply(null, lens) : null,
      max: lens.length ? Math.max.apply(null, lens) : null,
      n: lens.length,
      periods: per.slice(0, 6),
      symptoms: Object.keys(counts).map(function (k) { return { name: k, days: counts[k] }; })
        .sort(function (a, b) { return b.days - a.days || (a.name < b.name ? -1 : 1); }),
      logged: logged, window: w,
      lastLog: dates.length ? dates[dates.length - 1] : null
    };
  }
  // Franja de los últimos N días: un elemento por día, del más antiguo a hoy. level: 0 sin registro, 1 registro sin sangrado, 2..4 flujo.
  function strip(logs, today, n) {
    var map = byDate(logs), out = [], k;
    for (k = (n || 90) - 1; k >= 0; k--) {
      var d = addDays(today, -k), l = map[d];
      out.push({ date: d, level: !l ? 0 : !l.bleeding ? 1 : 1 + (Number(l.flow) || 1), symptoms: l ? (l.symptoms || []).length : 0 });
    }
    return out;
  }
  // Una frase que describe lo registrado (sin interpretar).
  function text(s) {
    if (!s.periods.length) return s.logged ? 'Registra el ciclo, pero sin días de sangrado en los registros compartidos.' : 'Sin registros de ciclo.';
    var t = s.day ? 'Día ' + s.day + ' del ciclo según sus registros' : 'Último inicio registrado hace más de 90 días';
    if (s.avg) t += ' · ciclo habitual ~' + s.avg + ' días (' + s.n + ' ' + (s.n === 1 ? 'ciclo' : 'ciclos') + (s.n > 1 && s.min !== s.max ? ', entre ' + s.min + ' y ' + s.max : '') + ')';
    return t + '.';
  }

  var api = { FLOW: FLOW, byDate: byDate, periodStarts: periodStarts, periods: periods, summary: summary, strip: strip, text: text };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SizigiaCiclo = api;
})(typeof window !== 'undefined' ? window : globalThis);
