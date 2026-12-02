// Notas de consulta por función (20261212_transcripts_permiso.sql) en Postgres en memoria (PGlite), sin tocar Supabase.
// Uso: npm i --no-save @electric-sql/pglite && node supabase/tests/transcripts.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.dirname(fileURLToPath(import.meta.url));
const mig = f => readFileSync(path.join(dir, '..', 'migrations', f), 'utf8');
// admin_log_access tal cual está en 20261207 (el resto de esa migración necesita tablas que aquí no están).
const acc = mig('20261207_admin_access_log.sql');
const i0 = acc.indexOf('create or replace function public.admin_log_access(');
const logFn = acc.slice(i0, acc.indexOf('end $$;', i0) + 'end $$;'.length);

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(coalesce(current_setting('request.jwt.claim.sub', true), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid $$;
  create table public.organizations (id uuid primary key default gen_random_uuid(), name text);
  create table public.org_members (org_id uuid references public.organizations(id), email text);
  create table public.patients (id uuid primary key default gen_random_uuid(), name text, auth_user_id uuid, org_id uuid references public.organizations(id));
  create table public.professionals (id uuid primary key default gen_random_uuid(), name text);
  create table public.access_log (id bigserial primary key, professional_id uuid references public.professionals(id), admin_email text,
    org_id uuid references public.organizations(id), patient_id uuid not null references public.patients(id), scope text not null,
    accessed_at timestamptz not null default now(), check ((professional_id is null) <> (admin_email is null)));
  create function public.my_org_ids() returns setof uuid language sql stable security definer set search_path = public as $$
    select m.org_id from public.org_members m join auth.users u on lower(u.email) = m.email where u.id = auth.uid() $$;
  create function public.is_patient_admin(p_patient uuid) returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.patients p where p.id = p_patient and p.org_id in (select public.my_org_ids())) $$;
  -- transcripts como está en Supabase (leída de pg_policies el 02-12): la persona lee las suyas, el admin todo por RLS.
  create table public.transcripts (id uuid primary key default gen_random_uuid(), patient_id uuid references public.patients(id) on delete cascade,
    session_date date, raw_text text, summary text, created_at timestamptz default now());
  alter table public.transcripts enable row level security;
  create policy transcripts_patient_read on public.transcripts for select using (patient_id in (select id from public.patients where auth_user_id = auth.uid()));
  create policy transcripts_admin_all on public.transcripts for all using (public.is_patient_admin(patient_id)) with check (public.is_patient_admin(patient_id));
  grant usage on schema public, auth to anon, authenticated;
`);
await db.exec(logFn);
await db.exec(`revoke all on function public.admin_log_access(uuid[], text) from public, anon, authenticated;`);
const SQL = mig('20261212_transcripts_permiso.sql');
await db.exec(SQL);
await db.exec(SQL); // idempotente
await db.exec('grant all on all tables in schema public to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;');

const O = { MH: '20000000-0000-0000-0000-000000000001', OT: '20000000-0000-0000-0000-000000000002' };
const U = { adm: '00000000-0000-0000-0000-0000000000a1', otro: '00000000-0000-0000-0000-0000000000a2', A: '00000000-0000-0000-0000-00000000000a', B: '00000000-0000-0000-0000-00000000000b' };
const P = { A: '10000000-0000-0000-0000-00000000000a', B: '10000000-0000-0000-0000-00000000000b' };
await db.exec(`
  insert into auth.users values ('${U.adm}', 'adm@mh.cl'), ('${U.otro}', 'adm@otra.cl'), ('${U.A}', 'a@x.cl'), ('${U.B}', 'b@x.cl');
  insert into public.organizations values ('${O.MH}', 'Medicina Humana'), ('${O.OT}', 'Otra');
  insert into public.org_members values ('${O.MH}', 'adm@mh.cl'), ('${O.OT}', 'adm@otra.cl');
  insert into public.patients values ('${P.A}', 'Ana', '${U.A}', '${O.MH}'), ('${P.B}', 'Beto', '${U.B}', '${O.OT}');
  insert into public.transcripts (patient_id, session_date, summary) values ('${P.A}', '2026-11-01', 'primera'), ('${P.A}', '2026-11-20', 'segunda'), ('${P.B}', '2026-11-05', 'de B');`);

async function as(who, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who }) : ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
const err = async (sql, p) => { try { await db.query(sql, p); return null; } catch (e) { return e.message; } };
const logs = async () => (await q(`select admin_email, org_id, patient_id, scope from public.access_log order by id`));
let ok = 0, bad = 0;
const t = (name, cond) => { cond ? ok++ : bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name); };
const Adm = fn => as(U.adm, fn), Otro = fn => as(U.otro, fn);

// Sin lectura directa del admin
t('admin: 0 notas por RLS directo', (await Adm(() => q(`select * from public.transcripts`))).length === 0);
// Por función: sus notas, en orden, y deja rastro
let r = await Adm(() => q(`select * from public.admin_transcripts($1)`, [P.A]));
t('admin_transcripts: 2 notas de Ana, la más nueva primero', r.length === 2 && r[0].summary === 'segunda');
let L = await logs();
t('registra 1 acceso consultas con correo y organización', L.length === 1 && L[0].scope === 'consultas' && L[0].admin_email === 'adm@mh.cl' && L[0].org_id === O.MH && L[0].patient_id === P.A);
// Otra organización: sin permiso y sin rastro
t('admin de otra organización: sin permiso', /sin permiso/.test(await Otro(() => err(`select * from public.admin_transcripts($1)`, [P.A]))));
t('admin de MH no lee notas de B', /sin permiso/.test(await Adm(() => err(`select * from public.admin_transcripts($1)`, [P.B]))));
t('los rechazos no registran', (await logs()).length === 1);
// La persona sigue leyendo las suyas y no las ajenas; no usa la función de admin
t('Ana lee sus 2 notas', (await as(U.A, () => q(`select * from public.transcripts`))).length === 2);
t('Ana no llama admin_transcripts', /sin permiso/.test(await as(U.A, () => err(`select * from public.admin_transcripts($1)`, [P.A]))));
t('anon no ejecuta admin_transcripts', !!(await as(null, () => err(`select * from public.admin_transcripts($1)`, [P.A]))));
t('la app no llama admin_log_access', !!(await Adm(() => err(`select public.admin_log_access(array['${P.A}'::uuid], 'consultas')`))));
// Crear: el admin sigue escribiendo notas de su organización por RLS
t('admin crea nota de Ana', (await Adm(() => err(`insert into public.transcripts (patient_id, session_date, summary) values ($1, '2026-12-01', 'tercera')`, [P.A]))) === null);
t('admin no crea nota de B', !!(await Adm(() => err(`insert into public.transcripts (patient_id, session_date, summary) values ($1, '2026-12-01', 'x')`, [P.B]))));
t('admin no edita por RLS', (await Adm(() => q(`update public.transcripts set summary = 'cambio' returning id`))).length === 0);
// Borrar: solo por función y solo de su organización
const idB = (await q(`select id from public.transcripts where patient_id = $1`, [P.B]))[0].id;
const idA = (await q(`select id from public.transcripts where summary = 'tercera'`))[0].id;
t('delete directo no borra', (await Adm(() => q(`delete from public.transcripts returning id`))).length === 0 && (await q(`select count(*)::int n from public.transcripts`))[0].n === 4);
t('admin no borra nota de B', /sin permiso/.test(await Adm(() => err(`select public.admin_delete_transcript($1)`, [idB]))));
t('id inexistente: sin permiso', /sin permiso/.test(await Adm(() => err(`select public.admin_delete_transcript(gen_random_uuid())`))));
t('admin borra nota de Ana', (await Adm(() => err(`select public.admin_delete_transcript($1)`, [idA]))) === null && (await q(`select count(*)::int n from public.transcripts`))[0].n === 3);
const idA2 = (await q(`select id from public.transcripts where patient_id = $1 limit 1`, [P.A]))[0].id;
t('Ana no borra con la función de admin', /sin permiso/.test(await as(U.A, () => err(`select public.admin_delete_transcript($1)`, [idA2]))));
t('políticas finales', JSON.stringify((await q(`select policyname, cmd from pg_policies where tablename = 'transcripts' order by policyname`)).map(p => p.policyname + ':' + p.cmd))
  === JSON.stringify(['transcripts_admin_insert:INSERT', 'transcripts_patient_read:SELECT']));

console.log(`\n${ok} pasan, ${bad} fallan`);
if (bad) process.exit(1);
