// Datos de salud que ve el admin (admin.html), siempre por funciones que dejan rastro en access_log
// (supabase/migrations/20261207_admin_access_log.sql): admin_feed() para Estado y el semáforo, admin_checkins() y
// admin_exam_dates() para una persona. El admin ya no lee esas tablas por RLS directo.
// Semáforo de los dos mundos, igual que el panel del equipo (assets/panel-coach.js): registro deportivo con
// computeSemaforo (mundo deportista o general según patients.training_style) y registro general (wellness_logs) con
// computeSemaforoComun. Usa semaforo.js. Núcleo puro exportado para Node (tests/admin-datos.test.mjs).
(function (root) {
  'use strict';
  var node = typeof module !== 'undefined' && module.exports;
  // En el navegador semaforo.js declara sus funciones con const: se leen por nombre, no desde window.
  function S() {
    if (node) return require('./semaforo.js');
    /* global computeSemaforo, computeSemaforoComun, semChecksHTML, SEM_LABEL, SEM_LABEL_COMUN */
    return { computeSemaforo: computeSemaforo, computeSemaforoComun: computeSemaforoComun, semChecksHTML: semChecksHTML, SEM_LABEL: SEM_LABEL, SEM_LABEL_COMUN: SEM_LABEL_COMUN };
  }

  var ORDER = { rojo: 0, amarillo: 1, gris: 2, verde: 3 };
  // Mismo criterio que worldOf() de panel-coach.js: sin respuesta = deportista.
  function worldOf(t) { return t === 'salud' || t === 'poco' ? 'general' : 'deportista'; }

  // Una fila del semáforo a partir de una fila de admin_feed(). null si la persona no tiene registros en la ventana.
  function semRow(p) {
    var s = S(), comun = p.mode === 'comun', freq = comun && p.frequency === 'semanal' ? 'semanal' : 'diaria';
    var logs = comun ? (p.wellness || []) : (p.athlete || []);
    if (!logs.length) return null;
    var world = worldOf(p.training_style);
    var sem = comun ? s.computeSemaforoComun(logs, freq) : s.computeSemaforo(logs, { world: world });
    var general = comun || world === 'general';
    var labels = general ? Object.assign({}, s.SEM_LABEL, s.SEM_LABEL_COMUN) : s.SEM_LABEL;
    return {
      id: p.patient_id, name: p.patient_name || '', mode: comun ? 'comun' : 'deportivo', frequency: freq, world: world, sem: sem, level: sem.level,
      label: labels[sem.level] || '',
      kind: comun ? 'Registro general ' + (freq === 'semanal' ? 'semanal' : 'diario') : world === 'general' ? 'Registro diario · mundo general' : 'Registro diario · deportista',
      source: comun ? 'Fuente: registro general autoinformado (energía, sueño y estrés)'
        : world === 'general' ? 'Fuente: registro diario autoinformado; sin regla de carga (no entrena con plan)' : 'Fuente: registro diario autoinformado'
    };
  }
  function semRows(feed) {
    return (feed || []).map(semRow).filter(Boolean).sort(function (a, b) { return ORDER[a.level] - ORDER[b.level] || a.name.localeCompare(b.name, 'es'); });
  }

  // Estado de admin.html a partir de admin_feed() y patient_logins (esta última sigue por RLS: es acceso, no salud).
  function statusFromFeed(feed, logins) {
    var checkins = {}, exams = {}, last = {};
    (feed || []).forEach(function (p) {
      checkins[p.patient_id] = new Set(p.checkin_dates || []);
      if (p.last_exam) exams[p.patient_id] = p.last_exam;
    });
    (logins || []).forEach(function (r) { if (!last[r.patient_id]) last[r.patient_id] = r.logged_in_at; });
    return { checkinsByPatient: checkins, lastExamByPatient: exams, lastLoginByPatient: last, semRows: semRows(feed), loaded: true, error: null };
  }

  // HTML del bloque "Semáforo" de Estado. esc: escapeHtml de admin.html. onOpen: nombre de la función que abre la ficha.
  function semaforoHTML(rows, esc, onOpen) {
    var s = S();
    var html = '<h3 style="margin:18px 0 4px 0;font-size:15px;">Semáforo</h3>' +
      '<div class="sub" style="margin-bottom:10px;font-size:12.5px;color:var(--muted);">Reglas simples y visibles sobre lo que cada persona registra. ' +
      'Deportista: sueño, fatiga, ánimo, dolor, estrés y carga. Mundo general: lo mismo sin la regla de carga. Registro general: energía, sueño y estrés, sin rojo. ' +
      'Propuesta pendiente de validación por el Dr. Acuña. Es una señal para conversar y cada alerta indica el dato que la origina; nunca reemplaza una evaluación clínica.</div>';
    if (!rows.length) return html + '<div class="empty-state">Nadie tiene registros en los últimos 60 días.</div>';
    html += '<table class="status-table"><thead><tr><th style="width:44px;"></th><th>Persona</th><th>Motivos y dato de origen</th><th>Último registro</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var sem = r.sem;
      var items = sem.reasons.length ? sem.reasons.map(function (x) { return '<div class="sem-reason"><span class="sem-dot ' + x.level + '"></span>' + esc(x.text) + '</div>'; }).join('')
        : '<div class="sem-reason muted">Sin alertas con los datos cargados.</div>';
      html += '<tr><td><span class="sem-dot big ' + r.level + '" title="' + esc(r.label) + '"></span></td>' +
        '<td><button class="patient-link" onclick="' + onOpen + '(\'' + esc(r.id) + '\')">' + esc(r.name) + '</button><div class="sem-label">' + esc(r.label) + '</div><div class="sem-label">' + esc(r.kind) + '</div></td>' +
        '<td>' + items + s.semChecksHTML(sem.checks || [], sem.why || '', esc) + '<div class="sem-src">' + esc(r.source) + '</div></td>' +
        '<td>' + (sem.last ? esc(sem.last.log_date) : '—') + '</td></tr>';
    });
    return html + '</tbody></table>';
  }

  var core = { worldOf: worldOf, semRow: semRow, semRows: semRows, statusFromFeed: statusFromFeed, semaforoHTML: semaforoHTML };
  if (node) { module.exports = core; return; }

  // ---------- Supabase (navegador) ----------
  async function loadStatus(sb, today) {
    try {
      var r = await Promise.all([
        sb.rpc('admin_feed', { p_today: today }),
        sb.from('patient_logins').select('patient_id, logged_in_at').order('logged_in_at', { ascending: false })
      ]);
      if (r[0].error || r[1].error) throw (r[0].error || r[1].error);
      return statusFromFeed(r[0].data || [], r[1].data || []);
    } catch (e) {
      return { checkinsByPatient: {}, lastExamByPatient: {}, lastLoginByPatient: {}, semRows: [], loaded: true, error: (e && e.message) || 'Error cargando estado' };
    }
  }
  async function loadCheckins(sb, id, limit) {
    var r = await sb.rpc('admin_checkins', limit ? { p_patient: id, p_limit: limit } : { p_patient: id });
    return r;
  }
  async function loadExamDates(sb, id) {
    var r = await sb.rpc('admin_exam_dates', { p_patient: id });
    return { data: (r.data || []).map(function (x) { return { patient_id: id, exam_date: x.exam_date }; }), error: r.error };
  }
  // Notas de consulta (transcripts): lectura y borrado solo por función (20261212_transcripts_permiso.sql).
  function loadTranscripts(sb, id) { return sb.rpc('admin_transcripts', { p_patient: id }); }
  function deleteTranscript(sb, id) { return sb.rpc('admin_delete_transcript', { p_id: id }); }
  root.SizigiaAdmin = Object.assign({}, core, { loadStatus: loadStatus, loadCheckins: loadCheckins, loadExamDates: loadExamDates,
    loadTranscripts: loadTranscripts, deleteTranscript: deleteTranscript });
})(typeof window !== 'undefined' ? window : this);
