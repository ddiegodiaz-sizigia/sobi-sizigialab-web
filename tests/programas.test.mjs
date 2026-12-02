import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const req = createRequire(import.meta.url);
const G = req('../assets/programas.js'), P = req('../assets/plan.js'), O = req('../assets/onboarding.js');
const SQL = readFileSync(new URL('../supabase/migrations/20261210_programas_base.sql', import.meta.url), 'utf8');

// Catálogo: 3 programas del doc de Manuel (sección 5), un paso por semana, hábito que cabe en el registro.
assert.deepEqual(G.PROGRAMS.map(p => [p.id, p.weeks]), [['sueno21', 3], ['fuerza40', 4], ['estres4', 4]]);
G.PROGRAMS.forEach(p => {
  assert.equal(p.steps.length, p.weeks, p.id);
  assert.ok(p.habit.length >= 2 && p.habit.length <= 40, p.habit);
  assert.equal(p.replaces, P.pillar(p.pillar).short);
  // Sincronía con la migración: id, semanas, título, hábito y hábito que reemplaza.
  assert.ok(SQL.includes(`('${p.id}', ${p.weeks}, '${p.title}', '${p.habit}', '${p.replaces}')`), 'program_info ' + p.id);
  p.compare.forEach(m => assert.ok(G.METRICS[m], m));
});
assert.ok(G.program('estres4').refer.includes('*4141'));
assert.ok(G.program('sueno21').refer.includes(G.REFER.toLowerCase()));
assert.equal(G.program('fuerza40').before.length, 4);
// Ningún texto como indicación médica ni la negación "no es X, es Y"; no usa "SOBI".
const all = JSON.stringify(G.PROGRAMS);
assert.ok(!/SOBI|receta|diagn[oó]stic|tratamiento/i.test(all));

// Interruptor: sin firma no se ve fuera de la demo.
G.PROGRAMS.forEach(p => assert.equal(p.signed, false, p.id + ' sigue en borrador'));
assert.deepEqual(G.visible({}), []);
assert.equal(G.visible({ demo: true }).length, 3);
assert.equal(G.signature(G.program('sueno21')), 'Borrador · pendiente de revisión médica');
assert.equal(G.signature(Object.assign({}, G.program('sueno21'), { signed: true })), 'Programa revisado y firmado por Dr. Manuel Acuña · versión 1');

// A quién va dirigido
const now = Date.UTC(2026, 11, 2);
assert.equal(G.fits(G.program('sueno21'), { pillars: { sueno: 2 } }), 'pilar');
assert.equal(G.fits(G.program('sueno21'), { goals: ['energia'], pillars: { sueno: 4 } }), 'objetivo');
assert.equal(G.fits(G.program('sueno21'), { goals: ['grasa'], pillars: { sueno: 3 } }), null);
assert.equal(G.fits(G.program('fuerza40'), { birthYear: 1980, now }), 'edad');
assert.equal(G.fits(G.program('fuerza40'), { goals: ['fuerza'], pillars: { movimiento: 3 }, birthYear: 1995, now }), 'objetivo');
assert.equal(G.fits(G.program('fuerza40'), { goals: ['fuerza'], pillars: { movimiento: 4 }, birthYear: 1995, now }), null);
assert.equal(G.fits(G.program('fuerza40'), { goals: ['envejecer'], birthYear: 1995, now }), 'objetivo'); // sin pilares basta el objetivo
assert.equal(G.fits(G.program('estres4'), { pillars: { estres: 1 } }), 'pilar');

// Recomendación: manda el objetivo 1, luego el pilar más bajo, al final la edad.
assert.equal(G.recommend({ goals: ['estres', 'dormir'], pillars: { sueno: 1, estres: 3 } }), 'estres4');
assert.equal(G.recommend({ goals: ['grasa'], pillars: { sueno: 2, estres: 1 } }), 'estres4');
assert.equal(G.recommend({ goals: ['grasa'], pillars: { sueno: 2, estres: 2 } }), 'sueno21'); // empate: orden del catálogo
assert.equal(G.recommend({ goals: ['grasa'], pillars: { sueno: 4, estres: 4 }, birthYear: 1970, now }), 'fuerza40');
assert.equal(G.recommend({ goals: ['grasa'], pillars: { sueno: 4, estres: 4 }, birthYear: 1995, now }), null);
assert.equal(G.recommend({ goals: ['dormir'] }, []), null); // nada visible, nada recomendado

// Avance por calendario
assert.deepEqual(G.weekInfo('2026-12-01', '2026-12-01', 3), { day: 1, week: 1, weeks: 3, finished: false, daysLeft: 21 });
assert.equal(G.weekInfo('2026-12-01', '2026-12-08', 3).week, 2);
assert.equal(G.weekInfo('2026-12-01', '2026-12-21', 3).finished, false);
assert.equal(G.weekInfo('2026-12-01', '2026-12-22', 3).finished, true);
assert.equal(G.weekInfo('2026-12-01', '2027-02-01', 3).week, 3);
assert.equal(G.habitHint({ program: 'sueno21', started_on: '2026-12-01' }, '2026-12-09'), 'Semana 2: bajar revoluciones');

// Hábitos: el del programa reemplaza al de inicio del mismo pilar; al terminar vuelve si keep.
const sueno = G.program('sueno21');
let st = G.startHabits(['Misma hora al despertar y luz AM', 'Proteína en cada comida'], sueno);
assert.deepEqual(st, { habits: ['Proteína en cada comida', 'Paso de la semana: sueño'], replaced: 'Misma hora al despertar y luz AM', error: null });
st = G.startHabits(['Leer 10 min'], sueno);
assert.equal(st.replaced, null);
assert.deepEqual(st.habits, ['Leer 10 min', 'Paso de la semana: sueño']);
assert.ok(G.startHabits(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'], sueno).error);
assert.deepEqual(G.endHabits(['Proteína en cada comida', 'Paso de la semana: sueño'], sueno, true), ['Proteína en cada comida', 'Misma hora al despertar y luz AM']);
assert.deepEqual(G.endHabits(['Proteína en cada comida', 'Paso de la semana: sueño'], sueno, false), ['Proteína en cada comida']);

// Comparación semana 1 contra la última
const pts = (from, vals) => vals.map((v, i) => ({ iso: new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), value: v }));
const cmp = G.compare(G.program('estres4'), { stress: [...pts('2026-11-01', [8, 7, 8]), ...pts('2026-11-22', [5, 4, 5])], sleep: pts('2026-11-01', [6, 6]) }, '2026-11-01');
assert.equal(cmp[0].text, 'Estrés: 7,7 → 4,7 (bajó)');
assert.equal(cmp[0].good, true);
assert.equal(cmp[1].text, 'Sueño: faltan registros para comparar');

// Estrés 8 o más por 2 semanas
assert.equal(G.stressAlert(pts('2026-11-19', Array(14).fill(8)), '2026-12-02'), true);
assert.equal(G.stressAlert(pts('2026-11-19', Array(14).fill(7)), '2026-12-02'), false);
assert.equal(G.stressAlert(pts('2026-11-27', [9, 9, 9]), '2026-12-02'), false); // pocos registros
assert.equal(G.stressAlert([{ iso: '2026-11-23', value: 8 }, { iso: '2026-11-30', value: 9 }], '2026-12-02', true), true); // semanal

// HTML: tarjeta de Hoy, lista y "Antes de partir"
let h = G.cardHTML({ program: 'sueno21', started_on: '2026-12-01' }, { today: '2026-12-09' });
assert.ok(h.includes('semana 2 de 3') && h.includes('Esta semana: Bajar revoluciones') && h.includes('Paso de la semana: sueño'));
assert.ok(h.includes('Borrador · pendiente de revisión médica') && h.includes(P.DISCLAIMER) && h.includes('conviene verlo con un profesional'));
h = G.cardHTML({ program: 'estres4', started_on: '2026-11-01' }, { today: '2026-11-20', alert: true });
assert.ok(h.includes('Tu estrés lleva 2 semanas en 8 o más') && h.includes('*4141'));
h = G.cardHTML({ program: 'sueno21', started_on: '2026-11-01' }, { today: '2026-11-25', compare: [{ text: 'Sueño: 6,0 → 7,0 h (subió)', good: true }] });
assert.ok(h.includes('Terminaste las 3 semanas') && h.includes('Sueño: 6,0 → 7,0 h (subió)') && h.includes('finish(true)'));
h = G.listHTML(G.PROGRAMS, 'estres4', { ack: 'fuerza40' });
assert.ok(h.indexOf('Estrés y recuperación') < h.indexOf('Sueño en 21 días') && h.includes('Te recomendamos') && h.includes('Antes de partir') && h.includes("confirm('fuerza40')"));
assert.ok(G.listHTML(G.PROGRAMS, null, { declined: 'fuerza40' }).includes('consúltalo con tu médico antes de empezar'));
assert.ok(!G.listHTML([{ ...sueno, title: '<b>x</b>' }], null).includes('<b>x</b>')); // escapa

// Onboarding: la sección solo aparece en demo; el elegido viaja en el payload; Fuerza pide "Antes de partir".
const s = Object.assign(O.fresh(now), { step: 'plan', goals: ['dormir'], minutes: 20, style: 'poco', birthYear: 1990, consent: { version: O.CONSENT_VERSION, at: 'x' }, pillars: { sueno: 2 } });
assert.equal(O.programs(s, {}).list.length, 0);
assert.ok(!O.screen(s, { now }).includes('¿Le sumas un programa?'));
assert.equal(O.programs(s, { demo: true, now }).rec, 'sueno21');
assert.ok(O.screen(s, { demo: true, now }).includes('¿Le sumas un programa?'));
assert.equal(O.payload(s).program, null);
assert.deepEqual(O.pickProgram(s, 'sueno21', false), { program: { id: 'sueno21', ack: false }, needsAck: false });
assert.deepEqual(O.pickProgram(s, 'fuerza40', false), { program: null, needsAck: true });
assert.deepEqual(O.pickProgram(s, 'fuerza40', true), { program: { id: 'fuerza40', ack: true }, needsAck: false });
s.program = { id: 'sueno21', ack: false };
assert.deepEqual(O.payload(s).program, { id: 'sueno21', ack: false });
assert.ok(O.screen(s, { demo: true, now }).includes('reemplaza tu hábito de sueño'));
console.log('programas: ok');
