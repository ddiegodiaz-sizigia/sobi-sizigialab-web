import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const A = createRequire(import.meta.url)('../assets/admin-datos.js');
const S = createRequire(import.meta.url)('../assets/semaforo.js');
const sql = readFileSync(new URL('../supabase/migrations/20261207_admin_access_log.sql', import.meta.url), 'utf8');
const html = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');

const iso = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const ath = (n, o) => Object.assign({ log_date: iso(n), sleep_hours: 7.5, sleep_quality: 7, fatigue: 4, mood: 7, stress: 4, pain_level: 0, trained: true, session_rpe: 5, session_minutes: 60 }, o);
const well = (n, o) => Object.assign({ period: 'dia', log_date: iso(n), energy: 7, sleep_hours: 7.5, sleep_quality: 7, stress: 3, habits: {} }, o);
const athDays = (k, o) => Array.from({ length: k }, (_, i) => ath(i, i === 0 ? o : {}));

// Mundo: igual que panel-coach.js (sin respuesta = deportista)
assert.equal(A.worldOf('competitivo'), 'deportista'); assert.equal(A.worldOf(null), 'deportista');
assert.equal(A.worldOf('salud'), 'general'); assert.equal(A.worldOf('poco'), 'general');

const feed = [
  { patient_id: 'a', patient_name: 'Ana', training_style: 'competitivo', mode: 'deportivo', athlete: athDays(30, { pain_level: 8 }), wellness: [], checkin_dates: [iso(0), iso(1)], last_exam: '2026-11-01' },
  { patient_id: 'b', patient_name: 'Beto', training_style: 'poco', mode: 'deportivo', athlete: athDays(30, {}), wellness: [] },
  { patient_id: 'c', patient_name: 'Carla', training_style: 'salud', mode: 'comun', frequency: 'diaria', athlete: [], wellness: [well(0, { energy: 2 }), well(1), well(2)] },
  { patient_id: 'd', patient_name: 'Dani', mode: 'deportivo', athlete: [], wellness: [], checkin_dates: [] }
];

// Mundo general con registro deportivo: mismo cálculo que computeSemaforo(world general), sin regla de carga
const b = A.semRow(feed[1]);
assert.equal(b.world, 'general'); assert.equal(b.mode, 'deportivo');
assert.deepEqual(b.sem, S.computeSemaforo(feed[1].athlete, { world: 'general' }));
assert.ok(!b.sem.checks.some(c => c.key === 'carga'), 'el mundo general no tiene regla de carga');
assert.ok(A.semRow(feed[0]).sem.checks.some(c => c.key === 'carga'), 'el deportista sí');
assert.equal(b.label, S.SEM_LABEL_COMUN[b.level], 'mundo general: etiqueta sin "atleta"');
assert.match(b.kind, /mundo general/);

// Registro general (wellness_logs): computeSemaforoComun, antes no aparecía en admin.html
const c = A.semRow(feed[2]);
assert.equal(c.mode, 'comun'); assert.equal(c.level, 'amarillo');
assert.deepEqual(c.sem, S.computeSemaforoComun(feed[2].wellness, 'diaria'));
assert.match(c.source, /registro general/);

// Rojo del deportista con dolor 8; sin registros = fuera de la tabla
const a = A.semRow(feed[0]);
assert.equal(a.level, 'rojo'); assert.equal(a.label, S.SEM_LABEL.rojo);
assert.equal(A.semRow(feed[3]), null);
assert.deepEqual(A.semRows(feed).slice(0, 2).map(r => r.id), ['a', 'c'], 'rojo y amarillo primero');

// Estado: check-ins de 7 días, último examen y último acceso
const st = A.statusFromFeed(feed, [{ patient_id: 'a', logged_in_at: '2026-12-02T10:00:00Z' }, { patient_id: 'a', logged_in_at: '2026-12-01T10:00:00Z' }]);
assert.equal(st.checkinsByPatient.a.size, 2); assert.equal(st.checkinsByPatient.d.size, 0);
assert.equal(st.lastExamByPatient.a, '2026-11-01'); assert.equal(st.lastExamByPatient.b, undefined);
assert.equal(st.lastLoginByPatient.a, '2026-12-02T10:00:00Z');
assert.equal(st.semRows.length, 3);

// HTML: escapa nombres y muestra las 3 fuentes
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const h = A.semaforoHTML(A.semRows(feed.concat([{ patient_id: 'x', patient_name: '<b>X</b>', mode: 'deportivo', athlete: athDays(3, {}) }])), esc, 'openPatientFile');
assert.ok(!h.includes('<b>X</b>') && h.includes('&lt;b&gt;X&lt;/b&gt;'));
assert.ok(h.includes("openPatientFile('a')"));
assert.ok(!/atleta/i.test(h), 'sin "atleta" en la tabla');
assert.match(A.semaforoHTML([], esc, 'f'), /Nadie tiene registros/);

// admin.html: datos de salud solo por las funciones que registran el acceso
for (const t of ['checkins', 'athlete_logs', 'patient_exams', 'wellness_logs']) assert.ok(!html.includes("sb.from('" + t + "')"), 'admin.html no lee ' + t + ' directo');
assert.ok(html.includes('<script src="assets/admin-datos.js"></script>'));

// SQL: access_log con actor profesional o admin
assert.match(sql, /alter table public\.access_log alter column professional_id drop not null/);
assert.match(sql, /check \(\(professional_id is null\) <> \(admin_email is null\)\)/);
// Cada función del admin revisa permiso y registra antes de devolver
const fn = name => { const i = sql.indexOf('create or replace function public.' + name + '('); return sql.slice(i, sql.indexOf('end $$;', i)); };
for (const [f, gate, scope] of [['admin_feed', 'public.is_admin()', 'semaforo'], ['admin_checkins', 'public.is_patient_admin(p_patient)', 'checkins'], ['admin_exam_dates', 'public.is_patient_admin(p_patient)', 'examenes']]) {
  const body = fn(f);
  assert.ok(body.includes('if not ' + gate + " then raise exception 'sin permiso'"), f + ' revisa permiso');
  const log = body.indexOf('public.admin_log_access(');
  assert.ok(log > 0 && body.includes("'" + scope + "')"), f + ' registra ' + scope);
  assert.ok(log < body.lastIndexOf('return'), f + ' registra antes de devolver');
}
assert.match(fn('admin_log_access'), /p\.org_id in \(select public\.my_org_ids\(\)\)/, 'solo registra personas de su organización');
assert.match(fn('admin_feed'), /p\.org_id in \(select public\.my_org_ids\(\)\) and not p\.archived/);
// Regla 4: nada de ciclo ni salud mental
assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /cycle|ciclo|salud_mental|mental/i);
// Sin lectura directa del admin en datos de salud
for (const [p, t] of [['athlete_logs_admin_select', 'athlete_logs'], ['checkins_admin_read', 'checkins'], ['wellness_logs_admin_select', 'wellness_logs'],
  ['biomarker_admin_select', 'biomarker_results'], ['documents_admin_select', 'documents'], ['injuries_admin_all', 'injuries'], ['injury_pain_admin_all', 'injury_pain_logs'],
  ['journal_admin_select', 'journal_entries'], ['log_settings_admin_select', 'log_settings'], ['meal_logs_admin_select', 'meal_logs'], ['measurements_admin_read', 'measurements'],
  ['nutrition_plans_admin_select', 'nutrition_plans'], ['patient_exams_admin_all', 'patient_exams'], ['documentos_admin_all', 'objects'], ['patient_exams_admin_all', 'objects']])
  assert.ok(sql.includes('drop policy if exists ' + p + ' on ' + (t === 'objects' ? 'storage' : 'public') + '.' + t + ';'), 'quita ' + p);
assert.doesNotMatch(sql, /create policy/, 'no crea políticas nuevas');
// La persona ve los accesos del admin; la función interna no se expone
assert.match(sql, /left join public\.professionals p on p\.id = a\.professional_id\s+left join public\.organizations o on o\.id = a\.org_id/);
assert.match(sql, /revoke all on function public\.admin_log_access\(uuid\[\], text\) from public, anon, authenticated;/);
assert.match(sql, /grant execute on function public\.admin_feed\(date\), public\.admin_checkins\(uuid, integer\), public\.admin_exam_dates\(uuid\) to authenticated;/);
assert.doesNotMatch(sql, /drop table|delete from|truncate/i, 'no borra datos');
console.log('admin-datos: OK');
