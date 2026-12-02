// Worker de Cloudflare: sirve el sitio estático (env.ASSETS) y la ruta POST /api/chat (chat con IA de Tok).
// Secreto: ANTHROPIC_API_KEY (Cloudflare > Workers > sobi-sizigialab-web > Settings > Variables and Secrets). Sin él, el chat responde "apagado".
// Supabase se llama con el token de la persona (sin service role): RLS y las funciones chat_send / chat_reply deciden.
// Prueba: tests/chat-worker.test.mjs. Reglas y textos: worker/chat-core.mjs.
import Anthropic from '@anthropic-ai/sdk';
import { MAX_INPUT, SAFETY, LIMIT_TEXT, REFUSAL_TEXT, screen, buildRequest, replyText } from './chat-core.mjs';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

async function rpc(env, token, fn, args) {
  const r = await fetch(env.SUPABASE_URL + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(args)
  });
  const text = await r.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { ok: r.ok, status: r.status, data };
}

function chileToday(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now || new Date());
}

export async function handleChat(request, env, deps = {}) {
  // GET: si el chat está encendido (la pantalla oculta la tarjeta si no). Cargar la clave es el interruptor.
  if (request.method === 'GET') return json(200, { on: !!env.ANTHROPIC_API_KEY });
  if (request.method !== 'POST') return json(405, { error: 'metodo' });
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json(403, { error: 'origen' });
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return json(401, { error: 'sesion' });

  let body; try { body = await request.json(); } catch (e) { return json(400, { error: 'mensaje' }); }
  const text = typeof (body && body.message) === 'string' ? body.message.trim() : '';
  if (!text || text.length > MAX_INPUT) return json(400, { error: 'mensaje', max: MAX_INPUT });

  const flag = screen(text);
  if (!flag && !env.ANTHROPIC_API_KEY) return json(503, { error: 'apagado' });

  const sent = await rpc(env, token, 'chat_send', { p_text: text, p_counts: !flag });
  if (!sent.ok) {
    const msg = String((sent.data && sent.data.message) || '');
    if (sent.status === 401 || /JWT|jwt/.test(msg)) return json(401, { error: 'sesion' });
    if (/menor de edad/.test(msg)) return json(403, { error: 'menor' });
    if (/no es paciente/.test(msg)) return json(403, { error: 'perfil' });
    return json(502, { error: 'base' });
  }
  const s = sent.data || {};
  if (!s.ok) return json(200, { reply: LIMIT_TEXT, flag: 'limite', used: s.used, limit: s.limit, saved: false });

  if (flag) {
    await rpc(env, token, 'chat_reply', { p_text: SAFETY[flag], p_flag: flag });
    return json(200, { reply: SAFETY[flag], flag, used: s.used, limit: s.limit, saved: true });
  }

  let reply, replyFlag = null;
  try {
    const client = deps.client || new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    const msg = await client.beta.messages.create(buildRequest(s.context, s.history, chileToday(deps.now)));
    reply = replyText(msg);
    if (!reply) { reply = REFUSAL_TEXT; replyFlag = 'rechazo'; }
  } catch (e) {
    console.error('chat: error de la IA', e && e.status, e && e.message);
    return json(502, { error: 'ia', used: s.used, limit: s.limit });
  }
  const saved = await rpc(env, token, 'chat_reply', { p_text: reply, p_flag: replyFlag });
  return json(200, { reply, flag: replyFlag, used: s.used, limit: s.limit, saved: saved.ok });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/chat') return handleChat(request, env);
    return env.ASSETS.fetch(request);
  }
};
