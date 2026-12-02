// Directorio de profesionales (20261213_directorio.sql) en Postgres en memoria (PGlite), sin tocar Supabase.
// Uso: npm i --no-save @electric-sql/pglite && node supabase/tests/directorio.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.dirname(fileURLToPath(import.meta.url));
const mig = f => readFileSync(path.join(dir, '..', 'migrations', f), 'utf8');

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(coalesce(current_setting('request.jwt.claim.sub', true), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create table public.organizations (id uuid primary key default gen_random_uuid(), name text not null, slug text not null unique);
  insert into public.organizations (name, slug) values ('Tok · registro abierto', 'tok-abierto');
  create table public.patients (id uuid primary key default gen_random_uuid(), name text, email text, auth_user_id uuid, phone text, org_id uuid references public.organizations(id));
  create table public.admins (email text primary key);
  create function public.is_admin() returns boolean language sql stable security definer as $$
    select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;
  create function public.is_platform_admin() returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.admins a join auth.users u on lower(u.email) = lower(a.email) where u.id = auth.uid()) $$;
  alter table public.patients enable row level security;
  create policy patients_own on public.patients for select using (auth_user_id = auth.uid());
  grant usage on schema public, auth, storage to anon, authenticated;
`);
for (const f of ['20261007_athlete_logs.sql', '20261008_care_links.sql', '20261009_consent_texts.sql', '20261023_mi_equipo.sql']) await db.exec(mig(f));
await db.exec(`alter table public.care_links drop constraint if exists care_links_scopes_check;
  alter table public.care_links add constraint care_links_scopes_check check (scopes <@ array['semaforo','ciclo','lesiones','nutricion','examenes','salud_mental','bitacora','equipo']::text[]);`);
await db.exec(mig('20261208_invitacion_profesional.sql'));
await db.exec(mig('20261209_limites_plan.sql'));
const SQL = mig('20261213_directorio.sql');
await db.exec(SQL);
await db.exec(SQL); // idempotente
await db.exec('grant all on all tables in schema public, storage to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;');

const uid = n => `00000000-0000-0000-0000-0000000000${n}`;
await db.exec(`insert into auth.users (id, email) values ('${uid('a1')}','a@x.cl'), ('${uid('a2')}','b@x.cl'), ('${uid('c1')}','coach@x.cl'), ('${uid('d1')}','kine@x.cl'), ('${uid('f1')}','fam@x.cl'), ('${uid('e1')}','manuel@x.cl')`);
await db.exec(`insert into public.admins (email) values ('manuel@x.cl')`);
for (const [n, e] of [['a1', 'a'], ['a2', 'b']])
  await db.exec(`insert into public.patients (name,email,auth_user_id,org_id) values ('Persona ${e}','${e}@x.cl','${uid(n)}',(select id from public.organizations where slug='tok-abierto'))`);
await db.exec(`insert into public.professionals (email,name,role,auth_user_id) values ('coach@x.cl','Coach Camila','entrenador','${uid('c1')}'), ('kine@x.cl','Kine Diego','kinesiologo','${uid('d1')}'), ('fam@x.cl','Mamá','familia','${uid('f1')}')`);

async function as(who, email, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who, email }) : ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
const err = async (sql, p) => { try { await db.query(sql, p); return null; } catch (e) { return e.message; } };
let ok = 0, bad = 0;
const t = (name, cond) => { cond ? ok++ : bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name); };
const coach = fn => as(uid('c1'), 'coach@x.cl', fn), kine = fn => as(uid('d1'), 'kine@x.cl', fn), fam = fn => as(uid('f1'), 'fam@x.cl', fn);
const A = fn => as(uid('a1'), 'a@x.cl', fn), B = fn => as(uid('a2'), 'b@x.cl', fn), manuel = fn => as(uid('e1'), 'manuel@x.cl', fn), anon = fn => as(null, '', fn);
const coachId = (await q(`select id from public.professionals where email='coach@x.cl'`))[0].id;
const kineId = (await q(`select id from public.professionals where email='kine@x.cl'`))[0].id;
const SAVE = `select public.save_my_directory_profile($1,$2,$3,$4,$5,$6,$7) s`;
const BIO = 'Acompaño a personas que vuelven a entrenar después de los 40, con fuerza y constancia.';
const photo = u => u + '/foto.jpg';
const search = (fn, role = null, text = null, online = false) => fn(() => q(`select * from public.directory_search($1,$2,$3)`, [role, text, online]));

// Ficha: crear y guardar
t('sin ficha: my_directory_profile vacío', (await coach(() => q(`select * from public.my_directory_profile()`))).length === 0);
t('persona no puede guardar ficha', /no es profesional/.test(await A(() => err(SAVE, ['x', 'y', 'z', 'c', 'ambas', null, null])) || ''));
t('familia no tiene directorio', /rol sin directorio/.test(await fam(() => err(SAVE, ['Mamá', 'Apoyo', BIO, 'Ñuñoa', 'ambas', null, null])) || ''));
t('foto en carpeta ajena rechazada', /foto invalida/.test(await coach(() => err(SAVE, ['Coach', 'Fuerza', BIO, 'Ñuñoa', 'ambas', photo(uid('d1')), null])) || ''));
t('modalidad inválida rechazada', /modalidad invalida/.test(await coach(() => err(SAVE, ['Coach', 'Fuerza', BIO, 'Ñuñoa', 'tele', null, null])) || ''));
t('guardar sin foto: borrador', (await coach(() => q(SAVE, ['Entrenadora, INACAP', 'Fuerza 40+', BIO, 'Ñuñoa', 'ambas', null, null])))[0].s === 'borrador');
t('enviar sin foto: ficha incompleta', /ficha incompleta/.test(await coach(() => err(`select public.submit_my_directory_profile()`)) || ''));
await coach(() => q(SAVE, ['Entrenadora, INACAP', 'Fuerza 40+', BIO, 'Ñuñoa', 'ambas', photo(uid('c1')), null]));
t('nadie escribe directo la tabla', !!(await coach(() => err(`update public.directory_profiles set status='publicado'`))) ||
  (await q(`select status from public.directory_profiles where professional_id=$1`, [coachId]))[0].status === 'borrador');
t('borrador no aparece en la búsqueda', (await search(A)).length === 0);
await coach(() => q(`select public.submit_my_directory_profile()`));
t('enviada: en revisión', (await coach(() => q(`select status from public.my_directory_profile()`)))[0].status === 'en_revision');
t('enviar dos veces: ya enviada', /ya enviada/.test(await coach(() => err(`select public.submit_my_directory_profile()`)) || ''));
t('en revisión no aparece en la búsqueda', (await search(A)).length === 0);

// Revisión
t('coach no ve la cola de revisión', /sin permiso/.test(await coach(() => err(`select * from public.directory_review_queue()`)) || ''));
t('coach no se aprueba solo', /sin permiso/.test(await coach(() => err(`select public.review_directory_profile($1,true,null,false)`, [coachId])) || ''));
const queue = await manuel(() => q(`select * from public.directory_review_queue()`));
t('Manuel ve la ficha en la cola con correo', queue.length === 1 && queue[0].email === 'coach@x.cl' && queue[0].status === 'en_revision');
t('Manuel lee la tabla por RLS', (await manuel(() => q(`select * from public.directory_profiles`))).length === 1);
t('otro profesional no lee la ficha ajena por RLS', (await kine(() => q(`select * from public.directory_profiles`))).length === 0);
t('rechazar sin motivo: falta motivo', /falta motivo/.test(await manuel(() => err(`select public.review_directory_profile($1,false,'  ',false)`, [coachId])) || ''));
await manuel(() => q(`select public.review_directory_profile($1,false,'Falta foto de rostro',false)`, [coachId]));
let me = (await coach(() => q(`select * from public.my_directory_profile()`)))[0];
t('rechazada: el profesional ve el motivo', me.status === 'rechazado' && me.review_note === 'Falta foto de rostro');
t('aprobar una rechazada: estado inválido', /estado invalido/.test(await manuel(() => err(`select public.review_directory_profile($1,true,null,false)`, [coachId])) || ''));
t('editar rechazada vuelve a borrador', (await coach(() => q(SAVE, ['Entrenadora, INACAP', 'Fuerza 40+', BIO, 'Ñuñoa', 'ambas', photo(uid('c1')) + '2', null])))[0].s === 'borrador');
await coach(() => q(`select public.submit_my_directory_profile()`));
await manuel(() => q(`select public.review_directory_profile($1,true,null,true)`, [coachId]));
me = (await coach(() => q(`select * from public.my_directory_profile()`)))[0];
t('aprobada: publicada; sin N° de registro no queda verificada', me.status === 'publicado' && me.sis_verified === false && !!me.reviewed_at);
t('revisor guardado', (await q(`select reviewed_by from public.directory_profiles where professional_id=$1`, [coachId]))[0].reviewed_by === 'manuel@x.cl');

// Kine con N° de registro
await kine(() => q(SAVE, ['Kinesiólogo, U. de Chile', 'Rodilla y hombro', BIO, 'Providencia', 'presencial', photo(uid('d1')), '123456']));
await kine(() => q(`select public.submit_my_directory_profile()`));
await manuel(() => q(`select public.review_directory_profile($1,true,'Entrevista ok',true)`, [kineId]));
t('kine con registro: verificado', (await kine(() => q(`select sis_verified from public.my_directory_profile()`)))[0].sis_verified === true);

// Búsqueda
let res = await search(A);
t('persona ve 2 publicadas, verificado primero', res.length === 2 && res[0].name === 'Kine Diego' && res[0].sis_verified);
t('búsqueda sin correo', !('email' in res[0]));
t('filtro por rol', (await search(A, 'entrenador')).map(r => r.name).join() === 'Coach Camila');
t('filtro por texto (especialidad)', (await search(A, null, 'rodilla')).map(r => r.name).join() === 'Kine Diego');
t('filtro por texto (comuna, sin mayúsculas)', (await search(A, null, 'ñuñoa')).map(r => r.name).join() === 'Coach Camila');
t('texto con % no rompe ni comodín', (await search(A, null, '%')).length === 0);
t('solo online', (await search(A, null, null, true)).map(r => r.name).join() === 'Coach Camila');
t('anon no busca', !!(await anon(() => err(`select * from public.directory_search(null,null,false)`))));
t('profesional también puede buscar', (await search(kine)).length === 2);

// Sumar desde el directorio: grant_care_link de siempre, con tope del plan (Gratis: 2)
await A(() => q(`select public.grant_care_link($1, array['semaforo'], 'v3-borrador', true)`, [coachId]));
res = await search(A);
t('A ya tiene a la coach: in_team', res.find(r => r.name === 'Coach Camila').in_team === true && res.find(r => r.name === 'Coach Camila').no_room === false);
await B(() => q(`select public.grant_care_link($1, array['semaforo'], 'v3-borrador', true)`, [coachId]));
await db.exec(`insert into public.patients (name,email,auth_user_id,org_id) values ('Persona c','c@x.cl','${uid('a3')}',(select id from public.organizations where slug='tok-abierto'))`);
const C = fn => as(uid('a3'), 'c@x.cl', fn);
t('cupo lleno: C lo ve antes de pedir', (await search(C)).find(r => r.name === 'Coach Camila').no_room === true);
t('cupo lleno: grant rechazado', /cupo lleno/.test(await C(() => err(`select public.grant_care_link($1, array['semaforo'], 'v3-borrador', true)`, [coachId])) || ''));

// Pausa y edición de una publicada
await coach(() => q(`select public.pause_my_directory_profile(true)`));
t('pausada: no aparece', !(await search(A)).some(r => r.name === 'Coach Camila'));
t('pausar dos veces: estado inválido', /estado invalido/.test(await coach(() => err(`select public.pause_my_directory_profile(true)`)) || ''));
await coach(() => q(`select public.pause_my_directory_profile(false)`));
t('vuelve sin revisión', (await search(A)).some(r => r.name === 'Coach Camila'));
t('editar publicada: vuelve a revisión', (await coach(() => q(SAVE, ['Entrenadora, INACAP', 'Fuerza 40+ y movilidad', BIO, 'Ñuñoa', 'ambas', photo(uid('c1')), null])))[0].s === 'en_revision');
t('en revisión otra vez: no aparece', !(await search(A)).some(r => r.name === 'Coach Camila'));
t('cambiar N° de registro quita la verificación', (await kine(() => q(SAVE, ['Kinesiólogo, U. de Chile', 'Rodilla y hombro', BIO, 'Providencia', 'presencial', photo(uid('d1')), '999999']))) &&
  (await kine(() => q(`select sis_verified from public.my_directory_profile()`)))[0].sis_verified === false);
t('mismo N° de registro mantiene la verificación', await (async () => {
  await kine(() => q(`select public.submit_my_directory_profile()`).catch(() => null));
  await manuel(() => q(`select public.review_directory_profile($1,true,null,true)`, [kineId]));
  await kine(() => q(SAVE, ['Kinesiólogo, U. de Chile', 'Rodilla, hombro y tobillo', BIO, 'Providencia', 'presencial', photo(uid('d1')), '999999']));
  return (await kine(() => q(`select sis_verified from public.my_directory_profile()`)))[0].sis_verified === true;
})());
t('Manuel baja una publicada con motivo', await (async () => {
  await manuel(() => q(`select public.review_directory_profile($1,true,null,true)`, [kineId]));
  await manuel(() => q(`select public.review_directory_profile($1,false,'Reclamo de una persona',false)`, [kineId]));
  return !(await search(A)).some(r => r.name === 'Kine Diego');
})());

// Storage
t('bucket público de 2 MB, solo imágenes', await (async () => { const b = (await q(`select * from storage.buckets where id='directorio'`))[0]; return b.public && Number(b.file_size_limit) === 2097152 && b.allowed_mime_types.includes('image/jpeg'); })());
t('profesional sube a su carpeta', !(await coach(() => err(`insert into storage.objects (bucket_id,name) values ('directorio',$1)`, [uid('c1') + '/f.jpg']))));
t('profesional no sube a carpeta ajena', !!(await coach(() => err(`insert into storage.objects (bucket_id,name) values ('directorio',$1)`, [uid('d1') + '/f.jpg']))));
t('persona no sube fotos al directorio', !!(await A(() => err(`insert into storage.objects (bucket_id,name) values ('directorio',$1)`, [uid('a1') + '/f.jpg']))));

console.log(`\n${ok} PASS, ${bad} FAIL`);
process.exit(bad ? 1 : 0);
