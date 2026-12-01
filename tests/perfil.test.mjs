import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const P = createRequire(import.meta.url)('../assets/perfil.js');
const now = new Date('2026-11-29T12:00:00');
const ok = { birthYear: 1988, sex: 'masculino', country: 'CL', goal: 'rendimiento', activity: '3_4', training: 'competitivo' };

// Perfil completo y cada campo obligatorio
assert.equal(P.validate(ok, now), '');
assert.equal(P.isComplete(ok), true);
assert.match(P.validate({ ...ok, birthYear: null }, now), /año/);
assert.match(P.validate({ ...ok, birthYear: 1919 }, now), /año/);
assert.match(P.validate({ ...ok, birthYear: 2027 }, now), /año/);
assert.match(P.validate({ ...ok, birthYear: 1988.5 }, now), /año/);
assert.match(P.validate({ ...ok, sex: '' }, now), /sexo/);
assert.equal(P.validate({ ...ok, sex: 'no_indica' }, now), '');
assert.match(P.validate({ ...ok, country: 'XX' }, now), /país/);
assert.match(P.validate({ ...ok, country: 'cl' }, now), /país/);
assert.match(P.validate({ ...ok, goal: 'volar' }, now), /objetivo/);
assert.match(P.validate({ ...ok, activity: '' }, now), /actividad/);
// Quien solo tenía sexo (perfil anterior) queda incompleto: vuelve a ver la tarjeta
assert.equal(P.isComplete({ sex: 'femenino', tracksCycle: true }), false);
assert.equal(P.isComplete(null), false);

// Años: del más reciente (hace 10 años) a 1920
const ys = P.years(now);
assert.equal(ys[0], 2016); assert.equal(ys[ys.length - 1], 1920);

// Países: Chile primero, en español, sin duplicados, códigos de 2 letras
const cs = P.countries();
assert.equal(cs[0][0], 'CL'); assert.equal(cs[0][1], 'Chile');
assert.ok(cs.some(c => c[0] === 'ES' && c[1] === 'España'));
assert.ok(cs.length > 230);
assert.equal(new Set(cs.map(c => c[0])).size, cs.length);
P.COUNTRY_CODES.forEach(c => assert.match(c, /^[A-Z]{2}$/));
const rest = cs.slice(1).map(c => c[1]);
assert.deepEqual(rest, [...rest].sort((a, b) => a.localeCompare(b, 'es')));

// Errores de la base → mensaje para la persona
assert.match(P.friendlyError('ERROR: pais invalido (P0001)'), /país/);
assert.match(P.friendlyError('objetivo invalido'), /objetivo/);
assert.match(P.friendlyError('algo raro'), /Reintenta/);

// Formulario: los cinco campos, valores marcados, mensaje escapado
const f = P.form(ok, { msg: '<b>x</b>' });
['pf_year', 'pf_sex', 'pf_country', 'pf_goal', 'pf_activity', 'pf_cycle'].forEach(id => assert.match(f, new RegExp('id="' + id + '"')));
assert.match(f, /value="1988" selected/); assert.match(f, /value="CL" selected/); assert.match(f, /value="3_4" selected/);
assert.doesNotMatch(f, /<b>x<\/b>/);
assert.match(f, /Prefiero no decirlo/);
assert.doesNotMatch(P.form(ok, {}), /Cancelar/);
assert.match(P.form(ok, { canCancel: true }), /Cancelar/);
assert.match(P.summary(ok), /Rendir mejor en mi deporte/);

// Listas sincronizadas con los checks de la migración
const sql = readFileSync(new URL('../supabase/migrations/20261201_perfil.sql', import.meta.url), 'utf8');
P.GOALS.forEach(g => assert.ok(sql.includes("'" + g[0] + "'"), g[0]));
P.ACTIVITY.forEach(a => assert.ok(sql.includes("'" + a[0] + "'"), a[0]));
P.SEXES.forEach(s => assert.ok(sql.includes("'" + s[0] + "'"), s[0]));
assert.ok(sql.includes('p_birth_year < ' + P.MIN_YEAR));
console.log('perfil: ok');

// ¿Cómo entrenas hoy? Obligatorio; define el mundo del semáforo (sin dato = deportista)
assert.match(P.validate({ ...ok, training: '' }, now), /entrenas/);
assert.match(P.validate({ ...ok, training: 'elite' }, now), /entrenas/);
assert.equal(P.friendlyError('entrenamiento invalido'), 'Elige cómo entrenas hoy.');
assert.equal(P.world('competitivo'), 'deportista'); assert.equal(P.world('salud'), 'general'); assert.equal(P.world('poco'), 'general'); assert.equal(P.world(null), 'deportista');
assert.match(P.form({}, {}), /pf_training/); assert.match(P.summary(ok), /Compito o entreno con un plan/);
