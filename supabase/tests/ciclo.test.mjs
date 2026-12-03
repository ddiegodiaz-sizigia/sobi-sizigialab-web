// Ciclo para el profesional (20261214_ciclo_profesional.sql) en Postgres en memoria (PGlite), sin tocar Supabase.
// Uso: npm i --no-save @electric-sql/pglite && node supabase/tests/ciclo.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.dirname(fileURLToPath(import.meta.url));
const SQL = readFileSync(path.join(dir, '..', 'migrations', '20261214_ciclo_profesional.sql'), 'utf8');

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(coalesce(current_setting('request.jwt.claim.sub', true), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid $$;
  create table public.patients (id uuid primary key, name text, auth_user_id uuid, sex text, tracks_cycle boolean);
  create table public.professionals (id uuid primary key, name text, auth_user_id uuid);
  create table public.care_links (id uuid primary key default gen_random_uuid(), professional_id uuid references public.professionals(id),
    patient_id uuid references public.patients(id), scopes text[] not null, revoked_at timestamptz);
  create table public.access_log (id bigserial primary key, professional_id uuid references public.professionals(id), patient_id uuid not null, scope text not null,
    accessed_at timestamptz not null default now());
  -- cycle_logs como en 20261020: solo la persona por RLS
  create table public.cycle_logs (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id), log_date date not null,
    bleeding boolean not null default false, flow smallint, cycle_day smallint, symptoms text[] not null default '{}', created_at timestamptz default now(), unique (patient_id, log_date));
  alter table public.cycle_logs enable row level security;
  create function public.current_patient_id() returns uuid language sql stable security definer set search_path = public as $$ select id from public.patients where auth_user_id = auth.uid() $$;
  create function public.current_professional_id() returns uuid language sql stable security definer set search_path = public as $$ select id from public.professionals where auth_user_id = auth.uid() $$;
  create policy cycle_logs_patient_all on public.cycle_logs for all using (patient_id = public.current_patient_id()) with check (patient_id = public.current_patient_id());
  grant usage on schema public, auth to anon, authenticated;
`);
await db.exec(SQL);
await db.exec(SQL); // idempotente
await db.exec('grant all on all tables in schema public to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;');

const U = { ana: '00000000-0000-0000-0000-00000000000a', beto: '00000000-0000-0000-0000-00000000000b', kine: '00000000-0000-0000-0000-0000000000c1', coach: '00000000-0000-0000-0000-0000000000c2', ex: '00000000-0000-0000-0000-0000000000c3' };
const P = { ana: '10000000-0000-0000-0000-00000000000a', beto: '10000000-0000-0000-0000-00000000000b' };
const R = { kine: '20000000-0000-0000-0000-0000000000c1', coach: '20000000-0000-0000-0000-0000000000c2', ex: '20000000-0000-0000-0000-0000000000c3' };
await db.exec(`
  insert into public.patients values ('${P.ana}', 'Ana', '${U.ana}', 'femenino', false), ('${P.beto}', 'Beto', '${U.beto}', null, null);
  insert into public.professionals values ('${R.kine}', 'Kine', '${U.kine}'), ('${R.coach}', 'Coach', '${U.coach}'), ('${R.ex}', 'Ex', '${U.ex}');
  insert into public.care_links (professional_id, patient_id, scopes, revoked_at) values
    ('${R.kine}', '${P.ana}', array['semaforo','ciclo'], null), ('${R.kine}', '${P.beto}', array['ciclo'], null),
    ('${R.coach}', '${P.ana}', array['semaforo','lesiones','bitacora'], null),
    ('${R.ex}', '${P.ana}', array['ciclo'], now());
  insert into public.cycle_logs (patient_id, log_date, bleeding, flow, symptoms) values
    ('${P.ana}', current_date - 400, true, 2, '{}'), ('${P.ana}', current_date - 30, true, 3, array['Cólicos']),
    ('${P.ana}', current_date - 29, true, 2, '{}'), ('${P.ana}', current_date - 1, true, 3, '{}');`);

async function as(who, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who }) : ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
const err = async (sql, p) => { try { await db.query(sql, p); return null; } catch (e) { return e.message; } };
const logs = async () => q(`select professional_id, patient_id, scope from public.access_log order by id`);
let ok = 0, bad = 0;
const t = (name, cond) => { cond ? ok++ : bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name); };

// Lectura directa: nadie más que la persona
t('kine: 0 filas de cycle_logs por RLS directo', (await as(U.kine, () => q(`select * from public.cycle_logs`))).length === 0);
t('Ana lee sus 4 filas', (await as(U.ana, () => q(`select * from public.cycle_logs`))).length === 4);

// Por función, con permiso ciclo: un año de registros, sin cycle_day ni ids, y un acceso registrado
let r = (await as(U.kine, () => q(`select public.patient_ciclo($1) as d`, [P.ana])))[0].d;
t('kine con permiso ciclo: 3 registros del último año', r.logs.length === 3);
t('trae fecha, sangrado, flujo y síntomas, nada más', JSON.stringify(Object.keys(r.logs[0]).sort()) === JSON.stringify(['bleeding', 'flow', 'log_date', 'symptoms']));
t('orden por fecha y síntomas', r.logs[0].symptoms[0] === 'Cólicos' && r.logs[2].flow === 3);
t('tracks_cycle true por sexo femenino', r.tracks_cycle === true);
let L = await logs();
t('registra 1 acceso ciclo del kine sobre Ana', L.length === 1 && L[0].scope === 'ciclo' && L[0].professional_id === R.kine && L[0].patient_id === P.ana);
r = (await as(U.kine, () => q(`select public.patient_ciclo($1) as d`, [P.beto])))[0].d;
t('sin registros y sin sexo: lista vacía y tracks_cycle false', r.logs.length === 0 && r.tracks_cycle === false);

// Sin permiso: rechaza y no deja rastro
t('coach sin permiso ciclo: rechazado', /sin permiso ciclo/.test(await as(U.coach, () => err(`select public.patient_ciclo($1)`, [P.ana]))));
t('vínculo revocado: rechazado', /sin permiso ciclo/.test(await as(U.ex, () => err(`select public.patient_ciclo($1)`, [P.ana]))));
t('la persona no usa la función de profesional', /sin permiso ciclo/.test(await as(U.ana, () => err(`select public.patient_ciclo($1)`, [P.ana]))));
t('anon no la ejecuta', !!(await as(null, () => err(`select public.patient_ciclo($1)`, [P.ana]))));
t('los rechazos no registran', (await logs()).length === 2);

// Retirar el permiso corta el acceso en la siguiente lectura
await db.exec(`update public.care_links set scopes = array['semaforo'] where professional_id = '${R.kine}' and patient_id = '${P.ana}'`);
t('permiso retirado: rechazado', /sin permiso ciclo/.test(await as(U.kine, () => err(`select public.patient_ciclo($1)`, [P.ana]))));
t('sin políticas nuevas en cycle_logs', JSON.stringify((await q(`select policyname from pg_policies where tablename = 'cycle_logs'`)).map(p => p.policyname)) === JSON.stringify(['cycle_logs_patient_all']));

console.log(`\n${ok} pasan, ${bad} fallan`);
if (bad) process.exit(1);
