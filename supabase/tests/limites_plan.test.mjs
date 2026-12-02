// Límites por plan (20261209_limites_plan.sql) en Postgres en memoria (PGlite), sin tocar Supabase.
// Uso: npm i --no-save @electric-sql/pglite && node supabase/tests/limites_plan.test.mjs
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
  create table public.organizations (id uuid primary key default gen_random_uuid(), name text not null, slug text not null unique);
  insert into public.organizations (name, slug) values ('Tok · registro abierto', 'tok-abierto'), ('Club', 'club');
  create table public.patients (id uuid primary key default gen_random_uuid(), name text, email text, auth_user_id uuid, phone text, org_id uuid references public.organizations(id));
  create table public.admins (email text primary key);
  create function public.is_admin() returns boolean language sql stable security definer as $$
    select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;
  alter table public.patients enable row level security;
  create policy patients_own on public.patients for select using (auth_user_id = auth.uid());
  grant usage on schema public, auth to anon, authenticated;
`);
for (const f of ['20261007_athlete_logs.sql', '20261008_care_links.sql', '20261009_consent_texts.sql', '20261023_mi_equipo.sql']) await db.exec(mig(f));
await db.exec(`alter table public.care_links drop constraint if exists care_links_scopes_check;
  alter table public.care_links add constraint care_links_scopes_check check (scopes <@ array['semaforo','ciclo','lesiones','nutricion','examenes','salud_mental','bitacora','equipo']::text[]);`);
await db.exec(mig('20261208_invitacion_profesional.sql'));
const SQL = mig('20261209_limites_plan.sql');
await db.exec(SQL);
await db.exec(SQL); // idempotente
await db.exec('grant all on all tables in schema public to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;');

// Personas: A, B, C, D llegaron solas (tok-abierto); K es de un club (no cuenta).
const id = n => `10000000-0000-0000-0000-0000000000${n}`, uid = n => `00000000-0000-0000-0000-0000000000${n}`;
const PER = { A: '0a', B: '0b', C: '0c', D: '0d', K: '0e' };
for (const [k, n] of Object.entries(PER))
  await db.exec(`insert into public.patients (id,name,email,auth_user_id,org_id) values ('${id(n)}','Persona ${k}','${k.toLowerCase()}@x.cl','${uid(n)}',
    (select id from public.organizations where slug = '${k === 'K' ? 'club' : 'tok-abierto'}'))`);
await db.exec(`insert into public.professionals (email,name,role,auth_user_id) values ('coach@x.cl','Coach C','entrenador','${uid('c1')}'), ('kine@x.cl','Kine D','kinesiologo','${uid('d1')}')`);

async function as(who, email, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who, email }) : ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
const err = async (sql, p) => { try { await db.query(sql, p); return null; } catch (e) { return e.message; } };
let ok = 0, bad = 0;
const t = (name, cond) => { cond ? ok++ : bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name); };
const P = k => fn => as(uid(PER[k]), k.toLowerCase() + '@x.cl', fn);
const coach = fn => as(uid('c1'), 'coach@x.cl', fn), kine = fn => as(uid('d1'), 'kine@x.cl', fn);
const V = 'v3-borrador';
const coachId = (await q(`select id from public.professionals where email = 'coach@x.cl'`))[0].id;
const plan = async () => (await coach(() => q(`select * from public.my_plan()`)))[0];
const active = async k => (await q(`select count(*)::int n from public.care_links where patient_id = $1 and professional_id = $2 and revoked_at is null`, [id(PER[k]), coachId]))[0].n;

// Catálogo
const plans = await coach(() => q(`select code, max_people from public.plans order by sort`));
t('planes: gratis 2, 15, 30, 50, 100 y sin tope', plans.map(p => p.code + ':' + p.max_people).join() === 'gratis:2,p15:15,p30:30,p50:50,p100:100,pmas:null');
t('nadie escribe el catálogo', !!(await coach(() => err(`update public.plans set max_people = 999 where code = 'gratis'`))) || (await q(`select max_people from public.plans where code = 'gratis'`))[0].max_people === 2);
let p0 = await plan();
t('sin fila: plan Gratis, 0 personas', p0.plan === 'gratis' && p0.max_people === 2 && p0.people === 0 && p0.paused === 0);
t('persona no tiene plan', (await P('A')(() => q(`select * from public.my_plan()`))).length === 0);

// Llenar el cupo gratis con el link
const code = (await coach(() => q(`select public.create_care_invite(array['semaforo','lesiones']) c`)))[0].c;
await P('A')(() => q(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code, V]));
await P('B')(() => q(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code, V]));
t('2 personas: cupo lleno', (await plan()).people === 2);
let info = await P('C')(() => q(`select * from public.care_invite_info($1)`, [code]));
t('info avisa a C que no hay cupo antes de elegir', info[0].no_room === true);
t('info: A (ya está) no ve "sin cupo"', (await P('A')(() => q(`select no_room from public.care_invite_info($1)`, [code])))[0].no_room === false);
t('info: el profesional no ve "sin cupo" en su link', (await coach(() => q(`select no_room from public.care_invite_info($1)`, [code])))[0].no_room === false);
t('C no se suma por el link: cupo lleno', /cupo lleno/.test(await P('C')(() => err(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code, V]))));
t('C tampoco por Mi equipo (grant_care_link)', /cupo lleno/.test(await P('C')(() => err(`select public.grant_care_link($1, array['semaforo'], $2, true)`, [coachId, V]))));
t('nada creado para C', (await active('C')) === 0);
t('K (de un club) se suma igual y no cuenta', (await P('K')(() => q(`select no_room from public.care_invite_info($1)`, [code])))[0].no_room === false);
await P('K')(() => q(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code, V]));
t('K activo y el conteo sigue en 2', (await active('K')) === 1 && (await plan()).people === 2);

// Cambiar permisos de quien ya está no cuenta como nueva
await P('A')(() => q(`select public.accept_care_invite($1, array['semaforo','lesiones'], $2, true)`, [code, V]));
await P('B')(() => q(`select public.grant_care_link($1, array['semaforo','examenes'], $2, true)`, [coachId, V]));
t('A y B cambian permisos con el cupo lleno', (await q(`select scopes from public.care_links where patient_id = $1 and revoked_at is null`, [id(PER.A)]))[0].scopes.join() === 'lesiones,semaforo'
  && (await q(`select scopes from public.care_links where patient_id = $1 and revoked_at is null`, [id(PER.B)]))[0].scopes.join() === 'semaforo,examenes');
const kineId = (await q(`select id from public.professionals where email = 'kine@x.cl'`))[0].id;
t('el otro profesional tiene su propio cupo', (await P('C')(() => err(`select public.grant_care_link($1, array['semaforo'], $2, true)`, [kineId, V]))) === null);

// Quitar libera cupo
await coach(() => q(`select public.end_care_link($1)`, [id(PER.B)]));
t('quitar a B libera un cupo y C entra', (await P('C')(() => err(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code, V]))) === null && (await plan()).people === 2);
t('B vuelve: cupo lleno otra vez', /cupo lleno/.test(await P('B')(() => err(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code, V]))));

// Subir y bajar de plan
t('la app no cambia el plan', !!(await coach(() => err(`select public.set_professional_plan($1, 'pmas')`, [coachId]))));
t('el profesional no escribe su plan directo', !!(await coach(() => err(`insert into public.professional_plans values ($1, 'pmas')`, [coachId]))));
t('plan inexistente se rechaza', /plan inexistente/.test(await err(`select public.set_professional_plan($1, 'oro')`, [coachId])));
t('subir a Pro 15 no pausa a nadie', (await q(`select public.set_professional_plan($1, 'p15') n`, [coachId]))[0].n === 0);
await P('B')(() => q(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code, V]));
await P('D')(() => q(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code, V]));
p0 = await plan();
t('Pro 15: 4 personas', p0.plan === 'p15' && p0.name === 'Pro 15' && p0.people === 4);
t('el profesional lee su plan por RLS y el otro no', (await coach(() => q(`select plan from public.professional_plans`))).length === 1 && (await kine(() => q(`select * from public.professional_plans`))).length === 0);

const n = (await q(`select public.set_professional_plan($1, 'gratis') n`, [coachId]))[0].n;
p0 = await plan();
t('bajar a Gratis con 4: las 4 quedan pausadas', n === 4 && p0.people === 0 && p0.paused === 4);
t('K (club) sigue activo', (await active('K')) === 1);
t('el coach ya no ve los datos de A', !(await coach(() => q(`select distinct patient_id from public.coach_feed()`))).some(r => r.patient_id === id(PER.A)));
const paused = await coach(() => q(`select * from public.plan_paused_people()`));
t('lista de pausadas: nombres y permisos, sin correo', paused.length === 4 && paused.map(r => r.name).join() === 'Persona A,Persona B,Persona C,Persona D' && !('email' in paused[0]));
t('el otro profesional no ve las pausadas', (await kine(() => q(`select * from public.plan_paused_people()`))).length === 0);
let teamA = await P('A')(() => q(`select * from public.my_care_team() where revoked_at is not null and ended_by_plan`));
t('A ve su vínculo pausado por el plan', teamA.length === 1 && teamA[0].plan_declined_at === null);

// Elegir quién sigue
await coach(() => q(`select public.restore_plan_link($1)`, [id(PER.A)]));
t('A vuelve con los mismos permisos', (await q(`select scopes, consent_version from public.care_links where patient_id = $1 and professional_id = $2 and revoked_at is null`, [id(PER.A), coachId]))[0].scopes.join() === 'lesiones,semaforo');
await P('D')(() => q(`select public.revoke_care_link($1)`, [coachId]));
t('D dice que no: deja de estar en la lista', !(await coach(() => q(`select patient_id from public.plan_paused_people()`))).some(r => r.patient_id === id(PER.D)));
t('y no se puede reactivar', /sin pausa/.test(await coach(() => err(`select public.restore_plan_link($1)`, [id(PER.D)]))));
await coach(() => q(`select public.restore_plan_link($1)`, [id(PER.B)]));
t('tercera persona: cupo lleno', /cupo lleno/.test(await coach(() => err(`select public.restore_plan_link($1)`, [id(PER.C)]))));
p0 = await plan();
t('quedan 2 activas y 1 pausada (C)', p0.people === 2 && p0.paused === 1);
t('persona no usa restore_plan_link', /no es profesional/.test(await P('C')(() => err(`select public.restore_plan_link($1)`, [id(PER.C)]))));
t('otro profesional no reactiva', /sin pausa/.test(await kine(() => err(`select public.restore_plan_link($1)`, [id(PER.C)]))));
t('reactivar dos veces da error', /sin pausa/.test(await coach(() => err(`select public.restore_plan_link($1)`, [id(PER.A)]))));
await db.exec(`update public.care_links set revoked_at = now() - interval '91 days' where patient_id = '${id(PER.C)}' and ended_by_plan and revoked_at is not null`);
t('después de 90 días ya no se puede elegir', (await plan()).paused === 0);

// Internas y anon
for (const f of ['care_plan_counts($1)', 'prof_plan_people($1)', 'prof_plan_cap($1)', 'care_plan_check($1, $1)'])
  t('la app no llama ' + f.split('(')[0], !!(await coach(() => err(`select public.${f}`, [coachId]))));
t('anon no ve su plan', !!(await as(null, '', () => err(`select * from public.my_plan()`))));
t('anon no lee el catálogo', (await as(null, '', () => q(`select * from public.plans`).catch(() => []))).length === 0);

console.log(`\n${ok} PASS, ${bad} FAIL`);
process.exit(bad ? 1 : 0);
