// Invitación del profesional (20261208_invitacion_profesional.sql) en Postgres en memoria (PGlite), sin tocar Supabase.
// Uso: npm i --no-save @electric-sql/pglite && node supabase/tests/invitacion.test.mjs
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
for (const f of ['20261007_athlete_logs.sql', '20261008_care_links.sql', '20261009_consent_texts.sql', '20261023_mi_equipo.sql']) await db.exec(mig(f));
// Permisos vigentes de care_links (20261029_caso_equipo.sql), sin cargar todo el módulo Caso.
await db.exec(`alter table public.care_links drop constraint if exists care_links_scopes_check;
  alter table public.care_links add constraint care_links_scopes_check check (scopes <@ array['semaforo','ciclo','lesiones','nutricion','examenes','salud_mental','bitacora','equipo']::text[]);`);
const SQL = mig('20261208_invitacion_profesional.sql');
await db.exec(SQL);
await db.exec(SQL); // idempotente
await db.exec('grant all on all tables in schema public to anon, authenticated; grant usage on all sequences in schema public to anon, authenticated;');

const U = { A: '00000000-0000-0000-0000-00000000000a', B: '00000000-0000-0000-0000-00000000000b', C: '00000000-0000-0000-0000-00000000000c', D: '00000000-0000-0000-0000-00000000000d' };
const P = { A: '10000000-0000-0000-0000-00000000000a', B: '10000000-0000-0000-0000-00000000000b' };
await db.exec(`
  insert into public.patients (id,name,email,auth_user_id) values ('${P.A}','Persona A','a@x.cl','${U.A}'), ('${P.B}','Persona B','b@x.cl','${U.B}');
  insert into public.professionals (email,name,role,auth_user_id) values ('coach@x.cl','Coach C','entrenador','${U.C}'), ('kine@x.cl','Kine D','kinesiologo','${U.D}');
`);

async function as(who, email, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who, email }) : ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
const err = async (sql, p) => { try { await db.query(sql, p); return null; } catch (e) { return e.message; } };
let ok = 0, bad = 0;
const t = (name, cond) => { cond ? ok++ : bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name); };
const coach = fn => as(U.C, 'coach@x.cl', fn), kine = fn => as(U.D, 'kine@x.cl', fn), A = fn => as(U.A, 'a@x.cl', fn), B = fn => as(U.B, 'b@x.cl', fn);
const V = 'v3-borrador';

// Crear link
t('persona no crea links', /no es profesional/.test(await A(() => err(`select public.create_care_invite(array['semaforo'])`))));
t('sin datos pedidos se rechaza', /al menos/.test(await coach(() => err(`select public.create_care_invite(array[]::text[])`))));
t('dato desconocido se rechaza', /invalido/.test(await coach(() => err(`select public.create_care_invite(array['semaforo','dni'])`))));
const code1 = (await coach(() => q(`select public.create_care_invite(array['semaforo','lesiones','semaforo']) c`)))[0].c;
t('código de 10 caracteres sin ambiguos', /^[2-9a-hjkmnp-z]{10}$/.test(code1));
let mine = await coach(() => q(`select * from public.my_care_invite()`));
t('my_care_invite: link activo, datos sin repetir, 0 sumados', mine.length === 1 && mine[0].code === code1 && mine[0].scopes.join() === 'lesiones,semaforo' && mine[0].joined === 0);
t('otro profesional no ve el link', (await kine(() => q(`select * from public.care_invites`))).length === 0 && (await kine(() => q(`select * from public.my_care_invite()`))).length === 0);
t('persona no lee care_invites directo', (await A(() => q(`select * from public.care_invites`))).length === 0);
t('nadie escribe care_invites directo', !!(await coach(() => err(`update public.care_invites set scopes = array['salud_mental']`))) || (await q(`select scopes from public.care_invites where code = $1`, [code1]))[0].scopes.join() === 'lesiones,semaforo');

// Ver la invitación
t('anon no ejecuta care_invite_info', !!(await as(null, '', () => err(`select * from public.care_invite_info($1)`, [code1]))));
let info = await A(() => q(`select * from public.care_invite_info($1)`, [' ' + code1.toUpperCase() + ' ']));
t('info: nombre, rol y datos pedidos (acepta mayúsculas y espacios)', info.length === 1 && info[0].name === 'Coach C' && info[0].role === 'entrenador' && info[0].scopes.join() === 'lesiones,semaforo' && info[0].current_scopes.length === 0 && info[0].own === false);
t('info no expone el correo', !('email' in info[0]));
t('info: código inexistente, sin filas', (await A(() => q(`select * from public.care_invite_info('zzzzzzzzzz')`))).length === 0);
t('info: own = true para el mismo profesional', (await coach(() => q(`select own from public.care_invite_info($1)`, [code1])))[0].own === true);

// Aceptar
t('sin aceptación se rechaza', /aceptación/.test(await A(() => err(`select public.accept_care_invite($1, array['semaforo'], $2, false)`, [code1, V]))));
t('dato no pedido se rechaza', /no pedido/.test(await A(() => err(`select public.accept_care_invite($1, array['semaforo','salud_mental'], $2, true)`, [code1, V]))));
t('sin datos se rechaza', /al menos/.test(await A(() => err(`select public.accept_care_invite($1, array[]::text[], $2, true)`, [code1, V]))));
t('versión inexistente se rechaza', /consentimiento/.test(await A(() => err(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code1, 'v99']))));
t('el profesional no acepta su propio link', /no es paciente|propio/.test(await coach(() => err(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code1, V]))));
t('nada creado por los rechazos', (await q(`select count(*)::int n from public.care_links`))[0].n === 0);
await A(() => q(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code1, V]));
let links = await q(`select * from public.care_links where patient_id = $1`, [P.A]);
t('A acepta solo semáforo (subconjunto)', links.length === 1 && links[0].scopes.join() === 'semaforo' && links[0].consent_version === V && links[0].invite_id && !links[0].revoked_at);
t('el coach ve a A en coach_feed', (await coach(() => q(`select distinct patient_id from public.coach_feed()`))).some(r => r.patient_id === P.A));
await B(() => q(`select public.accept_care_invite($1, array['semaforo','lesiones'], $2, true)`, [code1, V]));
t('my_care_invite cuenta 2 personas', (await coach(() => q(`select joined from public.my_care_invite()`)))[0].joined === 2);

// A ya comparte; un nuevo link que pide menos no le obliga a perder lo que compartía
const coachId = (await q(`select id from public.professionals where email = 'coach@x.cl'`))[0].id;
await A(() => q(`select public.grant_care_link($1, array['semaforo','examenes'], $2, true)`, [coachId, V]));
const code2 = (await coach(() => q(`select public.create_care_invite(array['equipo']) c`)))[0].c;
t('nuevo link desactiva el anterior', code2 !== code1 && (await A(() => q(`select * from public.care_invite_info($1)`, [code1]))).length === 0 && /invalido/.test(await A(() => err(`select public.accept_care_invite($1, array['semaforo'], $2, true)`, [code1, V]))));
info = await A(() => q(`select * from public.care_invite_info($1)`, [code2]));
t('info muestra lo que A ya comparte', info[0].current_scopes.slice().sort().join() === 'examenes,semaforo');
await A(() => q(`select public.accept_care_invite($1, array['semaforo','examenes','equipo'], $2, true)`, [code2, V]));
links = await q(`select * from public.care_links where patient_id = $1 order by granted_at`, [P.A]);
t('historial: 3 vínculos, 1 activo con lo pedido + lo previo', links.length === 3 && links.filter(l => !l.revoked_at).length === 1 && links.filter(l => !l.revoked_at)[0].scopes.join() === 'equipo,examenes,semaforo');
t('my_care_invite del link nuevo cuenta 1', (await coach(() => q(`select joined from public.my_care_invite()`)))[0].joined === 1);

// Quitar de mi panel
t('otro profesional no cierra el vínculo', /sin vinculo/.test(await kine(() => err(`select public.end_care_link($1)`, [P.B]))));
t('persona no usa end_care_link', /no es profesional/.test(await A(() => err(`select public.end_care_link($1)`, [P.B]))));
await coach(() => q(`select public.end_care_link($1)`, [P.B]));
const teamB = await B(() => q(`select * from public.my_care_team()`));
t('B ve el vínculo cerrado por el profesional', teamB.length === 1 && teamB[0].revoked_at && teamB[0].ended_by_professional === true);
t('el coach ya no ve a B', !(await coach(() => q(`select distinct patient_id from public.coach_feed()`))).some(r => r.patient_id === P.B));
t('cerrar dos veces da error', /sin vinculo/.test(await coach(() => err(`select public.end_care_link($1)`, [P.B]))));

// Desactivar
await coach(() => q(`select public.revoke_care_invite()`));
t('desactivado: sin link activo y no se acepta', (await coach(() => q(`select * from public.my_care_invite()`))).length === 0 && /invalido/.test(await B(() => err(`select public.accept_care_invite($1, array['equipo'], $2, true)`, [code2, V]))));
t('quien ya se sumó sigue', (await q(`select count(*)::int n from public.care_links where patient_id = $1 and revoked_at is null`, [P.A]))[0].n === 1);
t('la app no llama care_invite_new_code', !!(await coach(() => err(`select public.care_invite_new_code()`))));

console.log(`\n${ok} PASS, ${bad} FAIL`);
process.exit(bad ? 1 : 0);
