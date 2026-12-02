// Chat con IA (20261211_chat.sql) en Postgres en memoria (PGlite), sin tocar Supabase.
// Uso: npm i --no-save @electric-sql/pglite && node supabase/tests/chat.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.dirname(fileURLToPath(import.meta.url));
const mig = f => readFileSync(path.join(dir, '..', 'migrations', f), 'utf8');

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(coalesce(current_setting('request.jwt.claim.sub', true), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
  create table public.patients (id uuid primary key default gen_random_uuid(), name text, email text, auth_user_id uuid, phone text,
    sex text, birth_year smallint, goal text, activity_level text, training_style text);
  create table public.admins (email text primary key);
  create function public.is_admin() returns boolean language sql stable security definer as $$
    select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;
  alter table public.patients enable row level security;
  create policy patients_own on public.patients for select using (auth_user_id = auth.uid());
  grant usage on schema public, auth to anon, authenticated;
`);
for (const f of ['20261007_athlete_logs.sql', '20261008_care_links.sql']) await db.exec(mig(f));
// Lo mínimo de registro_comun (20261024), registro_unico (20261203), onboarding (20261204) y programas (20261210).
await db.exec(`
  alter table public.athlete_logs add column if not exists stress smallint; alter table public.athlete_logs add column if not exists habits jsonb;
  create table public.wellness_logs (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade,
    period text not null, log_date date not null, energy smallint, sleep_hours numeric(3,1), sleep_quality smallint, stress smallint,
    habits jsonb not null default '{}', notes text);
  create table public.onboarding_responses (patient_id uuid primary key references public.patients(id) on delete cascade, version integer not null,
    goals text[] not null default '{}', minutes integer, has text[] not null default '{}', pillars jsonb, plan jsonb not null);
  create table public.health_consent_events (id bigserial primary key, patient_id uuid not null, version text not null, action text not null, created_at timestamptz not null default now());
  create function public.health_consent_active(p_patient uuid) returns boolean language sql stable security definer set search_path = public as $$
    select coalesce((select e.action = 'accept' from public.health_consent_events e where e.patient_id = p_patient order by e.created_at desc, e.id desc limit 1), false) $$;
  create table public.program_enrollments (id bigserial primary key, patient_id uuid not null, program text not null, started_on date not null,
    status text not null default 'activo', habit text not null);
  create function public.program_info(p_program text, out weeks integer, out title text, out habit text, out replaces text) language sql immutable as $$
    select 3, 'Sueño en 21 días', 'Paso de la semana: sueño', 'Misma hora al despertar y luz AM' $$;
`);
const SQL = mig('20261211_chat.sql');
await db.exec(SQL);
await db.exec(SQL); // idempotente
await db.exec('grant all on all tables in schema public to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;');

const U = { A: '00000000-0000-0000-0000-00000000000a', B: '00000000-0000-0000-0000-00000000000b', M: '00000000-0000-0000-0000-00000000000c' };
const P = { A: '10000000-0000-0000-0000-00000000000a', B: '10000000-0000-0000-0000-00000000000b', M: '10000000-0000-0000-0000-00000000000c' };
await db.exec(`insert into public.patients (id,name,email,auth_user_id,birth_year,sex,training_style) values
    ('${P.A}','Ana Pérez','a@x.cl','${U.A}',1980,'femenino','salud'), ('${P.B}','Beto','b@x.cl','${U.B}',1990,null,null),
    ('${P.M}','Menor','m@x.cl','${U.M}',extract(year from current_date)::int - 15,null,null);
  insert into public.onboarding_responses (patient_id, version, goals, pillars, plan) values ('${P.A}', 1, array['dormir'], '{"sueno":2}', '{"focus":[{"pillar":"sueno","short":"Misma hora al despertar y luz AM"}]}');
  insert into public.athlete_logs (patient_id, log_date, sleep_hours, stress, notes) values ('${P.A}', current_date - 1, 6.5, 7, 'nota privada');
  insert into public.wellness_logs (patient_id, period, log_date, energy, notes) values ('${P.A}', 'dia', current_date - 2, 4, 'otra nota');
  insert into public.program_enrollments (patient_id, program, started_on, habit) values ('${P.A}', 'sueno21', current_date - 8, 'Paso de la semana: sueño');`);

async function as(who, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who }) : ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
const err = async (sql, p) => { try { await db.query(sql, p); return null; } catch (e) { return e.message; } };
let ok = 0, bad = 0;
const t = (name, cond) => { cond ? ok++ : bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name); };
const A = fn => as(U.A, fn), B = fn => as(U.B, fn);
const send = (txt, counts = true) => q(`select public.chat_send($1, $2) r`, [txt, counts]).then(r => r[0].r);

// Sin consentimiento: sin pilares ni registro.
let r = await A(() => send('¿Cómo duermo mejor?'));
t('send: ok, cuenta 1 de 60', r.ok === true && r.used === 1 && r.limit === 60);
t('contexto: nombre, edad, objetivos, plan y programa', r.context.first_name === 'Ana' && r.context.age > 40 && r.context.goals[0] === 'dormir'
  && r.context.plan.focus.length === 1 && r.context.program.title === 'Sueño en 21 días' && r.context.program.week === 2);
t('contexto sin consentimiento: sin pilares ni registro', r.context.health_consent === false && !('pillars' in r.context) && !('logs' in r.context));
t('historial con el mensaje', r.history.length === 1 && r.history[0].role === 'user');

await db.exec(`insert into public.health_consent_events (patient_id, version, action) values ('${P.A}', 'v1', 'accept')`);
t('respuesta guardada', (await A(() => err(`select public.chat_reply('Despierta a la misma hora.')`))) === null);
t('segunda respuesta sin mensaje pendiente se rechaza', /sin mensaje pendiente/.test(await A(() => err(`select public.chat_reply('otra')`))));
r = await A(() => send('¿y el estrés?'));
t('con consentimiento: pilares y registro de ambas tablas', r.context.pillars.sueno === 2 && r.context.logs.length === 2);
t('registro sin notas libres', !JSON.stringify(r.context.logs).includes('nota'));
t('historial en orden', r.history.map(h => h.role).join(',') === 'user,assistant,user');
t('marca inválida se rechaza', /marca invalida/.test(await A(() => err(`select public.chat_reply('x', 'otra')`))));
t('respuesta con marca de crisis', (await A(() => err(`select public.chat_reply('*4141', 'crisis')`))) === null);

// Lectura: solo la persona.
t('A ve su conversación', (await A(() => q(`select * from public.chat_messages`))).length === 4);
t('B no ve la de A', (await B(() => q(`select * from public.chat_messages`))).length === 0);
t('anon no ve mensajes', (await as(null, () => q(`select * from public.chat_messages`))).length === 0);
t('anon no ejecuta chat_send', !!(await as(null, () => err(`select public.chat_send('hola')`))));
t('nadie escribe directo', !!(await A(() => err(`insert into public.chat_messages (patient_id, role, content) values ('${P.A}', 'assistant', 'falso')`)))
  || (await q(`select count(*)::int n from public.chat_messages`))[0].n === 4);
t('chat_context no se llama directo', !!(await A(() => err(`select public.chat_context('${P.B}')`))));
t('quota de A', JSON.stringify((await A(() => q(`select public.chat_quota() r`)))[0].r) === JSON.stringify({ used: 2, limit: 60 }));

// Tope: al llegar a 60, no guarda ni cuenta; las crisis no cuentan y pasan igual.
await db.exec(`update public.chat_usage set n = 60 where patient_id = '${P.A}'`);
r = await A(() => send('hola'));
t('tope alcanzado', r.ok === false && r.reason === 'limite' && r.used === 60);
t('mensaje sobre el tope no se guarda', (await A(() => q(`select * from public.chat_messages`))).length === 4);
r = await A(() => send('quiero morir', false));
t('crisis pasa con tope lleno y no cuenta', r.ok === true && r.used === 60 && (await q(`select n from public.chat_usage where patient_id = '${P.A}'`))[0].n === 60);

// Validaciones.
t('mensaje vacío se rechaza', /mensaje invalido/.test(await B(() => err(`select public.chat_send('   ')`))));
t('mensaje largo se rechaza', /mensaje invalido/.test(await B(() => err(`select public.chat_send(repeat('a', 2001))`))));
t('menor de 18 se rechaza', /menor de edad/.test(await as(U.M, () => err(`select public.chat_send('hola')`))));
t('sin ficha de paciente se rechaza', /no es paciente/.test(await as('00000000-0000-0000-0000-0000000000ff', () => err(`select public.chat_send('hola')`))));
r = await B(() => send('hola'));
t('B sin onboarding: contexto mínimo', r.ok && r.context.first_name === 'Beto' && r.context.goals.length === 0 && r.context.program === null);

console.log(`\n${ok} pasan, ${bad} fallan`);
if (bad) process.exit(1);
