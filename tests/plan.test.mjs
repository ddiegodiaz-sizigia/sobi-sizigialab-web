import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const P = createRequire(import.meta.url)('../assets/plan.js');

// Catálogo: 6 pilares, 8 objetivos, hábitos cortos caben en el registro (set_log_settings: 2 a 40 caracteres)
assert.equal(P.PILLARS.length, 6);
assert.equal(P.GOALS.length, 8);
P.PILLARS.forEach(p => { assert.ok(p.short.length >= 2 && p.short.length <= 40, p.short); assert.ok(p.lo && p.hi && p.habit && p.q, p.id); });
assert.equal(new Set(P.PILLARS.map(p => p.short.toLowerCase())).size, 6);
P.GOALS.forEach(g => g.pillars.forEach(id => assert.ok(P.pillar(id), g.id + ' → ' + id)));
assert.equal(P.PROGRAMS, undefined); // los programas están en programas.js

const all = (o) => Object.assign({ sueno: 3, movimiento: 3, nutricion: 3, estres: 3, relaciones: 3, sustancias: 3 }, o);

// Los 2 pilares más bajos
let p = P.buildStarterPlan({ goals: ['grasa'], pillars: all({ sueno: 2, relaciones: 1 }) });
assert.equal(p.mode, 'pilares');
assert.deepEqual(p.focus.map(f => f.pillar), ['relaciones', 'sueno']);
assert.equal(p.focus[0].score, 1);
assert.equal(p.weeks, 4);
assert.equal(p.signedBy, 'Dr. Manuel Acuña');

// Empate: gana el pilar ligado al objetivo 1 (y luego al 2)
p = P.buildStarterPlan({ goals: ['estres', 'grasa'], pillars: all({ sueno: 2, nutricion: 2, estres: 2 }) });
assert.deepEqual(p.focus.map(f => f.pillar), ['estres', 'sueno']);
p = P.buildStarterPlan({ goals: ['grasa'], pillars: all({ sueno: 2, nutricion: 2, estres: 2 }) });
assert.deepEqual(p.focus.map(f => f.pillar), ['nutricion', 'sueno']);
// Sin objetivo que desempate: orden de los pilares
p = P.buildStarterPlan({ goals: [], pillars: all({ relaciones: 2, sustancias: 2 }) });
assert.deepEqual(p.focus.map(f => f.pillar), ['relaciones', 'sustancias']);

// Todo en 4 o 5 → mantención con el más bajo
p = P.buildStarterPlan({ goals: ['dormir'], pillars: { sueno: 4, movimiento: 5, nutricion: 4, estres: 5, relaciones: 5, sustancias: 5 } });
assert.equal(p.mode, 'mantencion');
assert.deepEqual(p.focus.map(f => f.pillar), ['sueno']);

// Algunos saltados: se usan los respondidos
p = P.buildStarterPlan({ goals: ['energia'], pillars: { movimiento: 4, relaciones: 2 } });
assert.deepEqual(p.focus.map(f => f.pillar), ['relaciones', 'movimiento']);

// Sin pilares (no aceptó el consentimiento) → plan según objetivo 1
p = P.buildStarterPlan({ goals: ['grasa', 'dormir'], pillars: {} });
assert.equal(p.mode, 'objetivo');
assert.deepEqual(p.focus.map(f => f.pillar), ['nutricion', 'movimiento']);
assert.equal(p.focus[0].score, null);
p = P.buildStarterPlan({ goals: ['estres'], pillars: { sueno: 1 } }); // un solo pilar no alcanza
assert.equal(p.mode, 'objetivo');
assert.deepEqual(p.focus.map(f => f.pillar), ['estres', 'sueno']);
p = P.buildStarterPlan({});
assert.deepEqual(p.focus.map(f => f.pillar), ['sueno', 'movimiento']);

// Valores fuera de rango y objetivos desconocidos se ignoran; máximo 3 objetivos
p = P.buildStarterPlan({ goals: ['x', 'dormir', 'grasa', 'fuerza', 'estres'], pillars: { sueno: 0, movimiento: 6, nutricion: 2.5 } });
assert.equal(p.mode, 'objetivo');
assert.deepEqual(p.goals, ['dormir', 'grasa', 'fuerza']);

// Cuándo sugerir un profesional
assert.equal(P.buildStarterPlan({ goals: ['dormir'], pillars: all({ sueno: 1 }) }).refer, true);
assert.equal(P.buildStarterPlan({ goals: ['dormir'], pillars: all({ estres: 1 }) }).refer, true);
assert.equal(P.buildStarterPlan({ goals: ['examen'], pillars: {} }).refer, true);
assert.equal(P.buildStarterPlan({ goals: ['dormir'], pillars: all({ relaciones: 1 }) }).refer, false);

// Frase de entrada según el modo
assert.match(P.intro(P.buildStarterPlan({ goals: ['grasa'], pillars: all({ sueno: 1, estres: 2 }) })), /2 pilares más bajos: sueño, y estrés y recuperación\./);
assert.match(P.intro(P.buildStarterPlan({ goals: ['grasa'], pillars: {} })), /bajar grasa/);
assert.match(P.intro(P.buildStarterPlan({ goals: [], pillars: { sueno: 5, movimiento: 4 } })), /Vas bien/);
assert.equal(P.joinNames(['Sueño', 'Movimiento']), 'sueño y movimiento');
assert.equal(P.joinNames(['Nutrición']), 'nutrición');
assert.match(P.intro(P.buildStarterPlan({ goals: ['grasa'], pillars: {} })), /trabajamos nutrición y movimiento\./);
console.log('plan: ok');
