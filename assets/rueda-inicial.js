/* Rueda inicial: radar SVG de los 6 pilares (1 a 5) para el onboarding de la puerta 2.
   radarSVG(pillars) → string SVG. Un pilar sin respuesta queda como hueco (punto vacío en el centro del eje y "—"), no como 0.
   Nueva y aparte de la Rueda antigua de rueda_final.html (apagada). */
(function (root) {
  var AXES = [['sueno', 'Sueño'], ['movimiento', 'Movimiento'], ['nutricion', 'Nutrición'], ['estres', 'Estrés'], ['relaciones', 'Relaciones'], ['sustancias', 'Sustancias']];
  var C = { bosque: '#2F4A2C', ocre: '#E9A33A', line: '#E3DFD3', muted: '#5E6A5A', tinta: '#1C1C1A' };

  function E(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function val(v) { return typeof v === 'number' && v >= 1 && v <= 5 ? v : null; }
  function r2(n) { return Math.round(n * 10) / 10; }

  // Ángulo del eje i: el primero arriba, en sentido horario.
  function pt(i, radius, cx, cy) {
    var a = -Math.PI / 2 + i * 2 * Math.PI / AXES.length;
    return [r2(cx + radius * Math.cos(a)), r2(cy + radius * Math.sin(a))];
  }

  // Puntos del polígono: [x, y, valor|null]. Sin respuesta → centro.
  function points(pillars, R, cx, cy) {
    pillars = pillars || {};
    return AXES.map(function (ax, i) { var v = val(pillars[ax[0]]); var p = pt(i, v == null ? 0 : R * v / 5, cx, cy); return [p[0], p[1], v]; });
  }

  function radarSVG(pillars, opts) {
    opts = opts || {};
    var S = opts.size || 320, cx = S / 2, cy = S / 2, R = S * 0.30, pad = 62;
    var out = ['<svg class="rueda-inicial" viewBox="' + (-pad) + ' -6 ' + (S + 2 * pad) + ' ' + (S + 12) + '" role="img" aria-label="' + E(summary(pillars)) + '" xmlns="http://www.w3.org/2000/svg">'];
    for (var k = 1; k <= 5; k++) {
      var ring = AXES.map(function (_, i) { return pt(i, R * k / 5, cx, cy).join(','); }).join(' ');
      out.push('<polygon points="' + ring + '" fill="none" stroke="' + C.line + '" stroke-width="' + (k === 5 ? 1.4 : 1) + '"/>');
    }
    AXES.forEach(function (_, i) { var p = pt(i, R, cx, cy); out.push('<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0] + '" y2="' + p[1] + '" stroke="' + C.line + '"/>'); });
    var pts = points(pillars, R, cx, cy);
    var answered = pts.filter(function (p) { return p[2] != null; }).length;
    if (answered >= 3) out.push('<polygon points="' + pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + '" fill="' + C.ocre + '" fill-opacity=".28" stroke="' + C.bosque + '" stroke-width="2" stroke-linejoin="round"/>');
    pts.forEach(function (p, i) {
      if (p[2] == null) { var q = pt(i, R * 0.2, cx, cy); out.push('<circle cx="' + q[0] + '" cy="' + q[1] + '" r="3.5" fill="#fff" stroke="' + C.muted + '" stroke-dasharray="2 2"/>'); }
      else out.push('<circle cx="' + p[0] + '" cy="' + p[1] + '" r="4.5" fill="' + C.bosque + '"/>');
    });
    AXES.forEach(function (ax, i) {
      var p = pt(i, R + 30, cx, cy), v = val((pillars || {})[ax[0]]);
      var anchor = Math.abs(p[0] - cx) < 4 ? 'middle' : (p[0] > cx ? 'start' : 'end');
      out.push('<text x="' + p[0] + '" y="' + p[1] + '" text-anchor="' + anchor + '" font-family="Plus Jakarta Sans,sans-serif" font-size="16" fill="' + C.tinta + '">' +
        E(ax[1]) + '<tspan x="' + p[0] + '" dy="18" font-weight="700" fill="' + (v == null ? C.muted : C.bosque) + '">' + (v == null ? '—' : v + '/5') + '</tspan></text>');
    });
    out.push('</svg>');
    return out.join('');
  }

  function summary(pillars) {
    pillars = pillars || {};
    return 'Tu rueda: ' + AXES.map(function (ax) { var v = val(pillars[ax[0]]); return ax[1] + ' ' + (v == null ? 'sin respuesta' : v + ' de 5'); }).join(', ') + '.';
  }

  var api = { AXES: AXES, points: points, radarSVG: radarSVG, summary: summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TokRueda = api;
})(typeof window !== 'undefined' ? window : this);
