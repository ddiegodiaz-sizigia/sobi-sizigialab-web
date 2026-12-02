// Programas base (20261210_programas_base.sql) en Postgres en memoria (PGlite), sin tocar Supabase.
// Uso: npm i --no-save @electric-sql/pglite && node supabase/tests/programas.test.mjs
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
  create table public.patients (id uuid primary key default gen_random_uuid(), name text, email text, auth_user_id uuid, phone text);
  create table public.admins (email text primary key);
  create function public.is_admin() returns boolean language sql stable security definer as $$
    select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;
  alter table public.patients enable row level security;
  create policy patients_own on public.patients for select using (auth_user_id = auth.uid());
  grant usage on schema public, auth to anon, authenticated;
`);
for (const f of ['20261007_athlete_logs.sql', '20261008_care_links.sql']) await db.exec(mig(f));
// Lo mínimo de journal_entries (20261020), log_settings (20261024) e is_patient_admin (20261101) para set_log_settings (20261206).
await db.exec(`
  create table public.journal_entries (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade,
    entry_date date not null default current_date, kind text not null, title text not null, body text, author_kind text not null,
    author_professional_id uuid, scope text not null default 'bitacora', visible_to_patient boolean not null default true, created_at timestamptz not null default now());
  create table public.log_settings (patient_id uuid primary key references public.patients(id) on delete cascade, mode text not null default 'deportivo',
    frequency text not null default 'diaria', habits text[] not null default '{}' check (cardinality(habits) <= 8), set_by text not null default 'paciente',
    set_by_professional uuid, updated_at timestamptz not null default now());
  create function public.is_patient_admin(p uuid) returns boolean language sql stable as $$ select false $$;
`);
await db.exec(mig('20261206_hoja_vida_habitos.sql'));
const SQL = mig('20261210_programas_base.sql');
await db.exec(SQL);
await db.exec(SQL); // idempotente
await db.exec('grant all on all tables in schema public to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;');

const U = { A: '00000000-0000-0000-0000-00000000000a', B: '00000000-0000-0000-0000-00000000000b' };
const P = { A: '10000000-0000-0000-0000-00000000000a', B: '10000000-0000-0000-0000-00000000000b' };
await db.exec(`insert into public.patients (id,name,email,auth_user_id) values ('${P.A}','Persona A','a@x.cl','${U.A}'), ('${P.B}','Persona B','b@x.cl','${U.B}');
  insert into public.log_settings (patient_id, habits) values ('${P.A}', array['Misma hora al despertar y luz AM','Proteína en cada comida']);`);

async function as(who, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who }) : ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
const err = async (sql, p) => { try { await db.query(sql, p); return null; } catch (e) { return e.message; } };
let ok = 0, bad = 0;
const t = (name, cond) => { cond ? ok++ : bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name); };
const A = fn => as(U.A, fn), B = fn => as(U.B, fn);
const habits = async id => (await q(`select habits from public.log_settings where patient_id = $1`, [id]))[0]?.habits;

t('programa inexistente se rechaza', /programa invalido/.test(await A(() => err(`select public.start_program('yoga')`))));
t('Fuerza sin "Antes de partir" se rechaza', /antes de partir/.test(await A(() => err(`select public.start_program('fuerza40')`))));
t('anon no ejecuta start_program', !!(await as(null, () => err(`select public.start_program('sueno21')`))));
t('sin ficha de paciente se rechaza', /no es paciente/.test(await as('00000000-0000-0000-0000-0000000000ff', () => err(`select public.start_program('sueno21')`))));

const r1 = (await A(() => q(`select public.start_program('sueno21') h`)))[0].h;
t('start: sale el hábito de inicio de sueño y entra el del programa', JSON.stringify(r1) === JSON.stringify(['Proteína en cada comida', 'Paso de la semana: sueño']));
t('start: log_settings queda igual a lo devuelto', JSON.stringify(await habits(P.A)) === JSON.stringify(r1));
let rows = await A(() => q(`select program, status, habit, replaced_habit, safety_ack, ended_on from public.program_enrollments`));
t('start: una fila activa con el hábito reemplazado', rows.length === 1 && rows[0].status === 'activo' && rows[0].replaced_habit === 'Misma hora al despertar y luz AM' && rows[0].ended_on === null);
t('segundo programa activo se rechaza', /ya tienes/.test(await A(() => err(`select public.start_program('estres4')`))));
t('terminar antes de tiempo se rechaza', /no ha terminado/.test(await A(() => err(`select public.end_program('terminado', true)`))));
t('estado inválido se rechaza', /estado invalido/.test(await A(() => err(`select public.end_program('pausado', true)`))));
t('B no ve el programa de A', (await B(() => q(`select * from public.program_enrollments`))).length === 0);
t('anon no ve programas', (await as(null, () => q(`select * from public.program_enrollments`))).length === 0);
t('nadie escribe directo', !!(await A(() => err(`insert into public.program_enrollments (patient_id, program, started_on, habit) values ('${P.A}', 'estres4', current_date, 'x')`)))
  || (await q(`select count(*)::int n from public.program_enrollments`))[0].n === 1);
let j = await q(`select title, body from public.journal_entries where patient_id = $1 and title like 'Programa%'`, [P.A]);
t('hoja de vida: "Programa: Sueño en 21 días"', j.length === 1 && j[0].title === 'Programa: Sueño en 21 días' && /3 semanas/.test(j[0].body) && /Reemplaza a: Misma hora/.test(j[0].body));

// Dejarlo con keep: vuelve el hábito de inicio.
const r2 = (await A(() => q(`select public.end_program('dejado', true) h`)))[0].h;
t('dejar: sale el del programa y vuelve el de inicio', JSON.stringify(r2) === JSON.stringify(['Proteína en cada comida', 'Misma hora al despertar y luz AM']));
rows = await A(() => q(`select status, ended_on from public.program_enrollments`));
t('dejar: fila en "dejado" con fecha', rows[0].status === 'dejado' && rows[0].ended_on !== null);
t('sin programa activo, terminar se rechaza', /sin programa/.test(await A(() => err(`select public.end_program('dejado', false)`))));

// Fuerza con confirmación; simular que ya pasaron las 4 semanas y terminar sin keep.
await A(() => q(`select public.start_program('fuerza40', true)`));
t('Fuerza: reemplaza el hábito de movimiento si no estaba, solo suma', JSON.stringify(await habits(P.A)) === JSON.stringify(['Proteína en cada comida', 'Misma hora al despertar y luz AM', 'Paso de la semana: fuerza']));
t('Fuerza: safety_ack guardado', (await A(() => q(`select safety_ack from public.program_enrollments where status = 'activo'`)))[0].safety_ack === true);
await db.exec(`update public.program_enrollments set started_on = started_on - 28 where status = 'activo'`);
const r3 = (await A(() => q(`select public.end_program('terminado', false) h`)))[0].h;
t('terminar sin keep: solo sale el del programa', JSON.stringify(r3) === JSON.stringify(['Proteína en cada comida', 'Misma hora al despertar y luz AM']));
j = await q(`select title, body from public.journal_entries where patient_id = $1 and title like 'Programa terminado%'`, [P.A]);
t('hoja de vida: "Programa terminado"', j.length === 1 && /4 semanas/.test(j[0].body));

// Persona sin log_settings y con 8 hábitos.
const r4 = (await B(() => q(`select public.start_program('estres4') h`)))[0].h;
t('sin registro configurado: crea log_settings con el hábito', JSON.stringify(r4) === JSON.stringify(['Paso de la semana: estrés']));
await B(() => q(`select public.end_program('dejado', false)`));
await db.exec(`update public.log_settings set habits = array['h1','h2','h3','h4','h5','h6','h7','h8'] where patient_id = '${P.B}'`);
t('con 8 hábitos y nada que reemplazar se rechaza', /maximo 8/.test(await B(() => err(`select public.start_program('sueno21')`))));
t('el rechazo no deja fila', (await B(() => q(`select count(*)::int n from public.program_enrollments where status = 'activo'`)))[0].n === 0);

console.log(`\n${ok} ok, ${bad} fallan`);
if (bad) process.exit(1);
