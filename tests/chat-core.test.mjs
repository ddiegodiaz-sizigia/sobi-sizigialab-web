import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import * as C from '../worker/chat-core.mjs';
const SQL = readFileSync(new URL('../supabase/migrations/20261211_chat.sql', import.meta.url), 'utf8');

// Crisis y urgencias: se detectan sin la IA, con o sin tildes y mayúsculas.
['Estoy pensando en suicidarme', 'a veces quiero morir', 'tengo ganas de hacerme daño', 'NO QUIERO VIVIR más', 'quisiera quitarme la vida']
  .forEach(t => assert.equal(C.screen(t), 'crisis', t));
['Tengo dolor en el pecho al subir escaleras', 'me falta el aire', 'Me desmayé ayer', 'se me durmió un lado de la cara', 'no puedo respirar bien']
  .forEach(t => assert.equal(C.screen(t), 'urgencia', t));
['¿Cómo duermo mejor?', 'me duele la espalda después de entrenar', 'quiero bajar grasa', 'estoy estresado con el trabajo', 'me muero de sueño en la tarde']
  .forEach(t => assert.equal(C.screen(t), null, t));
// La crisis gana a la urgencia y los textos fijos llevan los números.
assert.equal(C.screen('me falta el aire y quiero morir'), 'crisis');
assert.ok(C.SAFETY.crisis.includes('*4141') && C.SAFETY.crisis.includes('131'));
assert.ok(C.SAFETY.urgencia.includes('131'));
assert.ok(C.LIMIT_TEXT.includes(String(C.LIMIT)));

// Tope sincronizado con la migración.
assert.ok(SQL.includes('select ' + C.LIMIT + ' $$'), 'chat_limit');

// Reglas de la sección 6 presentes en el texto del sistema.
['131', '*4141', 'Medicamentos', 'Suplementos', 'diagnóstico', 'Exámenes alterados', 'Embarazo', 'conducta alimentaria', 'crónicas', 'anabólicos', '18 años', 'nunca una indicación médica']
  .forEach(k => assert.ok(C.SYSTEM.includes(k), k));
assert.ok(!/SOBI/.test(C.SYSTEM), 'sin SOBI en el copy');

// Contexto: con consentimiento trae pilares y registro; sin él, no.
const ctx = { first_name: 'Ana', age: 44, sex: 'femenino', training_style: 'salud', goals: ['dormir', 'energia'], health_consent: true,
  plan: { weeks: 4, mode: 'pilares', focus: [{ pillar: 'sueno', habit: 'Despertar a la misma hora', short: 'Misma hora al despertar y luz AM' }] },
  program: { title: 'Sueño en 21 días', week: 2, weeks: 3 }, pillars: { sueno: 2, estres: 3 }, logs: [{ fecha: '2026-12-01', sueno_h: 6.5, estres: 7 }] };
const t = C.contextText(ctx, '2026-12-02');
['Ana', '44 años', 'dormir mejor, tener más energía', 'sueño: Despertar a la misma hora', 'semana 2 de 3', 'sueño 2', '"sueno_h":6.5', 'Fecha de hoy: 2026-12-02']
  .forEach(k => assert.ok(t.includes(k), k));
const sin = C.contextText({ first_name: 'Ana', health_consent: false, pillars: { sueno: 2 }, logs: [{ estres: 9 }] });
assert.ok(!sin.includes('sueño 2') && !sin.includes('estres') && sin.includes('no ha dado consentimiento'));

// Historial: empieza con la persona y descarta vacíos.
assert.deepEqual(C.toMessages([{ role: 'assistant', content: 'hola' }, { role: 'user', content: ' ' }, { role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]),
  [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]);

// Petición: Opus 5.5, esfuerzo bajo, respaldo ante rechazo, sistema fijo en caché y datos de la persona aparte.
const r = C.buildRequest(ctx, [{ role: 'user', content: 'hola' }], '2026-12-02');
assert.equal(r.model, 'claude-opus-5-5');
assert.equal(r.output_config.effort, 'low');
assert.equal(r.fallbacks, 'default');
assert.deepEqual(r.betas, ['server-side-fallback-2026-07-01']);
assert.equal(r.system[0].text, C.SYSTEM);
assert.ok(r.system[0].cache_control && !r.system[1].cache_control);
assert.ok(!('thinking' in r) && !('temperature' in r));

// Respuesta: texto, o null si rechaza.
assert.equal(C.replyText({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: ' Hola ' }] }), 'Hola');
assert.equal(C.replyText({ stop_reason: 'refusal', content: [{ type: 'text', text: 'x' }] }), null);
assert.equal(C.replyText({ stop_reason: 'end_turn', content: [] }), null);

// Migración: sin lectura de admin ni profesional, y solo funciones para escribir.
assert.ok(!/is_platform_admin|org_admin|care_link/.test(SQL.split('create or replace function public.chat_quota')[0]), 'solo la persona lee');
assert.ok(!/for (insert|update|delete)/.test(SQL), 'sin escritura directa');
assert.ok(/revoke all on function public\.chat_context\(uuid\) from public, anon, authenticated/.test(SQL));
console.log('chat-core: OK');
