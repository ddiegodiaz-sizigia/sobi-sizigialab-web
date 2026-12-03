import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const req = createRequire(import.meta.url);
const C = req('../assets/ciclo.js');
const F = req('../assets/ficha-profesional.js');
const T = '2026-10-20';
const add = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const bleed = (start, n, sym = []) => Array.from({ length: n }, (_, j) => ({ log_date: add(start, j), bleeding: true, flow: 2, symptoms: j === 0 ? sym : [] }));

// Inicios: el primer día de cada sangrado seguido
const logs = [...bleed('2026-07-01', 5, ['Cólicos']), ...bleed('2026-07-29', 4, ['Cólicos', 'Fatiga']), ...bleed('2026-08-28', 5), ...bleed('2026-09-25', 3),
  { log_date: '2026-10-10', bleeding: false, flow: null, symptoms: ['Hinchazón'] }];
const map = C.byDate(logs);
assert.deepEqual(C.periodStarts(map), ['2026-07-01', '2026-07-29', '2026-08-28', '2026-09-25']);

// Períodos: del más nuevo al más antiguo, con días de sangrado y largo del ciclo; el último está en curso
const per = C.periods(map);
assert.deepEqual(per.map(p => [p.start, p.bleedDays, p.length]), [['2026-09-25', 3, null], ['2026-08-28', 5, 28], ['2026-07-29', 4, 30], ['2026-07-01', 5, 28]]);

// Resumen: mismas cuentas que la tarjeta de la persona (día desde el último inicio, promedio redondeado)
const s = C.summary(logs, T, 90);
assert.equal(s.day, 26); assert.equal(s.avg, 29); assert.equal(s.n, 3); assert.equal(s.min, 28); assert.equal(s.max, 30);
assert.equal(s.lastLog, '2026-10-10');
// Síntomas de los últimos 90 días (desde el 23-07): el 01-07 queda fuera
assert.deepEqual(s.symptoms, [{ name: 'Cólicos', days: 1 }, { name: 'Fatiga', days: 1 }, { name: 'Hinchazón', days: 1 }]);
assert.equal(s.logged, 13, '4 + 5 + 3 días de sangrado y 1 sin sangrado dentro de 90 días');
assert.equal(C.text(s), 'Día 26 del ciclo según sus registros · ciclo habitual ~29 días (3 ciclos, entre 28 y 30).');

// Sin datos y sin sangrado: frases neutras, sin veredicto
const e = C.summary([], T); assert.equal(e.day, null); assert.equal(e.avg, null); assert.deepEqual(e.periods, []);
assert.equal(C.text(e), 'Sin registros de ciclo.');
assert.equal(C.text(C.summary([{ log_date: T, bleeding: false, symptoms: [] }], T)), 'Registra el ciclo, pero sin días de sangrado en los registros compartidos.');
// Un solo inicio: sin ciclo habitual; inicio hace más de 90 días: sin día del ciclo
assert.equal(C.text(C.summary(bleed('2026-10-15', 2), T)), 'Día 6 del ciclo según sus registros.');
assert.equal(C.summary(bleed('2026-06-01', 3), T).day, null);
// Seis períodos como máximo en la tabla
const many = []; for (let k = 0; k < 9; k++) many.push(...bleed(add('2026-02-01', k * 28), 3));
assert.equal(C.summary(many, T).periods.length, 6);

// Franja: 90 días del más antiguo a hoy; nivel 0 sin registro, 1 sin sangrado, 2-4 según flujo
const st = C.strip([{ log_date: T, bleeding: true, flow: 3, symptoms: ['Cólicos'] }, { log_date: add(T, -1), bleeding: false, symptoms: [] }, { log_date: add(T, -2), bleeding: true, flow: null, symptoms: [] }], T, 90);
assert.equal(st.length, 90); assert.equal(st[89].date, T); assert.equal(st[0].date, add(T, -89));
assert.deepEqual(st.slice(-3).map(x => x.level), [2, 1, 4], 'sangrado sin flujo cuenta como escaso');
assert.equal(st[89].symptoms, 1); assert.equal(st[0].level, 0);

// Ficha del profesional: pestaña Ciclo con su función, al final; el demo la muestra para Paula Ríos
assert.deepEqual(F.SECTIONS.map(x => x.key), ['equipo', 'lesiones', 'examenes', 'nutricion', 'ciclo']);
assert.equal(F.SECTIONS[4].rpc, 'patient_ciclo');
assert.deepEqual(F.sections(['ciclo']).map(x => x.key), ['portada', 'ciclo'], 'ciclo es tema de la hoja de vida: con portada');
assert.ok(F.demoLinked([]).find(p => p.patient_name === 'Paula Ríos').scopes.includes('ciclo'));
const v = F.cicloView(F.demoData('ciclo', T), T);
assert.equal(v.tracks, true); assert.equal(v.summary.day, 2); assert.equal(v.summary.avg, 28); assert.equal(v.summary.n, 3);
assert.deepEqual(v.summary.periods.map(p => p.bleedDays), [2, 4, 5, 5]);
assert.equal(v.strip.length, 90);
assert.equal(F.cicloView({}, T).text, 'Sin registros de ciclo.');
assert.equal(F.cicloView({ tracks_cycle: false, logs: [] }, T).tracks, false);

// Mi equipo: los permisos de ciclo, salud mental y hoja de vida ya se ven en la pantalla del profesional
const eq = readFileSync(new URL('../assets/mi-equipo.js', import.meta.url), 'utf8');
for (const k of ['ciclo', 'salud_mental', 'bitacora']) assert.match(eq, new RegExp(`key: '${k}'[^\\n]*live: true`), k + ' visible hoy');
assert.match(readFileSync(new URL('../equipo.html', import.meta.url), 'utf8'), /assets\/ciclo\.js[\s\S]*assets\/ficha-profesional\.js/, 'ciclo.js se carga antes de la ficha');

// Migración: única puerta del profesional a cycle_logs, con permiso explícito y registro de acceso (regla 4)
const sql = readFileSync(new URL('../supabase/migrations/20261214_ciclo_profesional.sql', import.meta.url), 'utf8');
assert.match(sql, /create or replace function public\.patient_ciclo\(p_patient uuid\)/);
assert.match(sql, /revoked_at is null and 'ciclo' = any \(l\.scopes\)/);
assert.match(sql, /insert into public\.access_log \(professional_id, patient_id, scope\) values \(v_prof, p_patient, 'ciclo'\)/);
assert.doesNotMatch(sql, /create policy/, 'sin políticas nuevas sobre cycle_logs');
assert.match(sql, /revoke all on function public\.patient_ciclo\(uuid\) from public, anon/);
console.log('ciclo ok');
