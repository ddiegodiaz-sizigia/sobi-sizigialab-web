import assert from 'node:assert/strict';
import { handleChat } from '../worker/index.mjs';
import { SAFETY, LIMIT_TEXT, REFUSAL_TEXT } from '../worker/chat-core.mjs';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', ANTHROPIC_API_KEY: 'k' };
let calls = [], sendResult;
globalThis.fetch = async (url, init) => {
  const fn = url.split('/rpc/')[1], args = JSON.parse(init.body);
  calls.push({ fn, args, auth: init.headers.authorization });
  if (fn === 'chat_send') return new Response(JSON.stringify(sendResult.data), { status: sendResult.status || 200 });
  return new Response(null, { status: 204 });
};
const req = (body, headers = {}) => new Request('https://sizigialab.cl/api/chat', { method: 'POST',
  headers: Object.assign({ authorization: 'Bearer tok', 'content-type': 'application/json', origin: 'https://sizigialab.cl' }, headers), body: JSON.stringify(body) });
const fakeClient = (msg, seen) => ({ beta: { messages: { create: async (p) => { if (seen) seen.push(p); if (msg instanceof Error) throw msg; return msg; } } } });
const run = async (r, env = ENV, deps = {}) => { calls = []; const res = await handleChat(r, env, deps); return { status: res.status, body: await res.json() }; };
const okSend = { data: { ok: true, used: 3, limit: 60, context: { first_name: 'Ana', health_consent: false }, history: [{ role: 'user', content: '¿Cómo duermo mejor?' }] } };

// Sin sesión, otro origen, mensaje vacío o largo.
assert.equal((await run(req({ message: 'hola' }, { authorization: '' }))).status, 401);
assert.equal((await run(req({ message: 'hola' }, { origin: 'https://otro.cl' }))).status, 403);
assert.equal((await run(req({ message: '  ' }))).status, 400);
assert.equal((await run(req({ message: 'x'.repeat(2001) }))).status, 400);

// Respuesta normal: llama a la IA con el token de la persona y guarda la respuesta.
sendResult = okSend; let seen = [];
let r = await run(req({ message: '¿Cómo duermo mejor?' }), ENV, { client: fakeClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Despierta a la misma hora.' }] }, seen), now: new Date('2026-12-02T15:00:00Z') });
assert.equal(r.status, 200); assert.equal(r.body.reply, 'Despierta a la misma hora.'); assert.equal(r.body.used, 3);
assert.deepEqual(calls.map(c => c.fn), ['chat_send', 'chat_reply']);
assert.ok(calls.every(c => c.auth === 'Bearer tok'));
assert.equal(calls[0].args.p_counts, true);
assert.deepEqual(calls[1].args, { p_text: 'Despierta a la misma hora.', p_flag: null });
assert.equal(seen[0].messages.length, 1); assert.ok(seen[0].system[1].text.includes('2026-12-02'));

// Rechazo de la IA: texto fijo y marca.
r = await run(req({ message: 'hola' }), ENV, { client: fakeClient({ stop_reason: 'refusal', content: [] }) });
assert.equal(r.body.reply, REFUSAL_TEXT); assert.equal(calls[1].args.p_flag, 'rechazo');

// Error de la IA: 502 y no guarda respuesta.
r = await run(req({ message: 'hola' }), ENV, { client: fakeClient(new Error('caída')) });
assert.equal(r.status, 502); assert.deepEqual(calls.map(c => c.fn), ['chat_send']);

// Crisis: texto fijo, no cuenta en el tope, no llama a la IA y funciona aunque el chat esté apagado.
seen = [];
r = await run(req({ message: 'quiero morir' }), { SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_ANON_KEY: 'anon' }, { client: fakeClient({}, seen) });
assert.equal(r.status, 200); assert.equal(r.body.reply, SAFETY.crisis); assert.equal(r.body.flag, 'crisis');
assert.equal(calls[0].args.p_counts, false); assert.deepEqual(calls[1].args, { p_text: SAFETY.crisis, p_flag: 'crisis' }); assert.equal(seen.length, 0);

// Apagado (sin clave): 503 sin tocar la base.
r = await run(req({ message: 'hola' }), { SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_ANON_KEY: 'anon' });
assert.equal(r.status, 503); assert.equal(calls.length, 0);

// Tope alcanzado: texto del tope, sin IA.
sendResult = { data: { ok: false, reason: 'limite', used: 60, limit: 60 } }; seen = [];
r = await run(req({ message: 'hola' }), ENV, { client: fakeClient({}, seen) });
assert.equal(r.body.reply, LIMIT_TEXT); assert.equal(r.body.flag, 'limite'); assert.equal(seen.length, 0);

// Errores de la base: menor de edad y sesión vencida.
sendResult = { status: 400, data: { message: 'menor de edad' } };
assert.equal((await run(req({ message: 'hola' }))).body.error, 'menor');
sendResult = { status: 401, data: { message: 'JWT expired' } };
assert.equal((await run(req({ message: 'hola' }))).status, 401);
console.log('chat-worker: OK');
