import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const req = createRequire(import.meta.url);
const L = req('../assets/limites.js'), Q = req('../assets/mi-equipo.js');
const sql = readFileSync(new URL('../supabase/migrations/20261209_limites_plan.sql', import.meta.url), 'utf8');

// Catálogo: el mismo en la app y en SQL (decisión de Diego 02-12: Gratis 2; 15, 30, 50, 100 y sin tope)
const rows = [...sql.matchAll(/\('([a-z0-9]+)', '([^']+)', (\d+|null), \d+\)/g)].map(m => ({ code: m[1], name: m[2], max: m[3] === 'null' ? null : Number(m[3]) }));
assert.deepEqual(rows, L.PLANS);
assert.deepEqual(L.PLANS.map(p => p.max), [2, 15, 30, 50, 100, null]);

// Línea del plan y nivel
const g = (people, paused = 0, max = 2, name = 'Gratis') => ({ plan: 'x', name, max_people: max, people, paused });
assert.equal(L.planLine(g(1)), '1 de 2 personas · plan Gratis');
assert.equal(L.planLine(g(12, 0, null, 'Pro +')), '12 personas · plan Pro +');
assert.equal(L.planLine(g(1, 0, 15, 'Pro 15')), '1 de 15 personas · plan Pro 15');
assert.equal(L.level(g(0)), 'ok'); assert.equal(L.level(g(1)), 'ok'); assert.equal(L.level(g(2)), 'full');
assert.equal(L.level(g(11, 0, 15)), 'ok'); assert.equal(L.level(g(12, 0, 15)), 'near'); assert.equal(L.level(g(15, 0, 15)), 'full');
assert.equal(L.level(g(500, 0, null)), 'ok', 'sin tope nunca se llena');
assert.equal(L.level(g(0, 3)), 'paused'); assert.equal(L.level(g(2, 1)), 'paused', 'con pausadas se muestra la lista aunque esté lleno');
assert.equal(L.free(g(1)), 1); assert.equal(L.free(g(3)), 0); assert.equal(L.free(g(3, 0, null)), null);

// Textos: dicen qué pasa y cómo hacer espacio; sin "SOBI"
assert.match(L.fullText(g(2)), /^Llegaste a 2 de 2 personas de tu plan Gratis\. Nadie más puede sumarse/);
assert.match(L.fullText(g(2)), /organización no cuentan/);
assert.match(L.pausedText(g(0, 3)), /^3 personas quedaron en pausa porque tu plan cambió a Gratis.*Puedes mantener a 2 personas más\. Tienes 90 días/);
assert.match(L.pausedText(g(1, 1)), /^1 persona quedó en pausa.*mantener a 1 persona más/);
assert.match(L.pausedText(g(2, 1)), /plan está lleno: para mantener a alguien, primero quita/);
assert.equal(L.noRoomText('Camila'), Q.noRoomText('Camila'), 'mismo texto en el panel y en Mi equipo');
assert.match(Q.noRoomText('Camila'), /No se compartió ningún dato tuyo/);
for (const t of [L.fullText(g(2)), L.pausedText(g(0, 3)), L.noRoomText('X')]) assert.doesNotMatch(t, /SOBI|bitácora/i);

// Persona: estado del vínculo
const team = rows2 => Q.teamFromLinks(rows2)[0];
const base = { professional_id: 'p', name: 'Javiera', role: 'nutricionista', scopes: ['nutricion'] };
assert.equal(Q.linkState(team([{ ...base, granted_at: '2026-11-01T10:00:00Z', revoked_at: null }])).kind, 'active');
assert.equal(Q.linkState(team([{ ...base, granted_at: '2026-11-01T10:00:00Z', revoked_at: '2026-12-01T10:00:00Z', ended_by_plan: true }])).kind, 'paused');
assert.equal(Q.linkState(team([{ ...base, granted_at: '2026-11-01T10:00:00Z', revoked_at: '2026-12-01T10:00:00Z', ended_by_plan: true, plan_declined_at: '2026-12-02T10:00:00Z' }])).kind, 'revoked', 'dijo que no: ya no está en pausa');
assert.equal(Q.linkState(team([{ ...base, granted_at: '2026-11-01T10:00:00Z', revoked_at: '2026-12-01T10:00:00Z', ended_by_professional: true }])).kind, 'closed_pro');
assert.equal(Q.linkState(team([{ ...base, granted_at: '2026-11-01T10:00:00Z', revoked_at: '2026-12-01T10:00:00Z' }])).kind, 'revoked');
assert.equal(Q.linkState(team([{ ...base, granted_at: '2026-11-01T10:00:00Z', revoked_at: '2026-12-01T10:00:00Z', ended_by_plan: true },
  { ...base, granted_at: '2026-12-01T11:00:00Z', revoked_at: null }])).kind, 'active', 'el profesional la mantuvo');

// SQL: el tope se revisa en la base, en las dos entradas, antes de cerrar el vínculo anterior
for (const fn of ['grant_care_link', 'accept_care_invite']) {
  const body = sql.slice(sql.indexOf('function public.' + fn + '('), sql.indexOf('end $$;', sql.indexOf('function public.' + fn + '(')));
  assert.ok(body.indexOf('care_plan_check(') > 0 && body.indexOf('care_plan_check(') < body.indexOf('update public.care_links set revoked_at'), fn + ' revisa el cupo antes de cerrar el vínculo');
}
assert.match(sql, /if exists \(select 1 from public\.care_links where patient_id = p_patient and professional_id = p_prof and revoked_at is null\) then return;/, 'cambiar permisos no cuenta');
assert.match(sql, /o\.slug = 'tok-abierto'/, 'solo cuentan quienes llegaron solos');
assert.match(sql, /pg_advisory_xact_lock/);
assert.match(sql, /revoke all on function [^;]*public\.set_professional_plan\(uuid, text\) from public, anon, authenticated/, 'la app no cambia el plan');
assert.doesNotMatch(sql, /create policy [^;]*for (insert|update|delete|all)/i, 'nadie escribe planes directo');
assert.doesNotMatch(sql, /drop table|delete from/i);
assert.doesNotMatch(sql.slice(sql.indexOf('plan_paused_people() returns'), sql.indexOf('-- 10)')), /email/, 'la lista de pausadas no expone correos');

console.log('limites: OK');
