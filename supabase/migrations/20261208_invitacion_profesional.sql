-- Invitación del profesional: el profesional crea un link reutilizable que pide ciertos datos; cada persona que lo abre
-- elige qué comparte (solo dentro de lo pedido) y acepta el mismo consentimiento de Mi equipo. El profesional pide, la persona concede.
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261023_mi_equipo.sql, 20261029_caso_equipo.sql y 20261130_registro_abierto.sql.
-- Prueba: supabase/tests/invitacion.test.mjs (PGlite) y prueba en transacción en Supabase (docs/ESTADO.md).

-- 1) Links de invitación. Uno activo por profesional; generar otro desactiva el anterior.
create table if not exists public.care_invites (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  code text not null unique check (code ~ '^[2-9a-hjkmnp-z]{10}$'),
  scopes text[] not null check (cardinality(scopes) > 0
    and scopes <@ array['semaforo','ciclo','lesiones','nutricion','examenes','salud_mental','bitacora','equipo']::text[]),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index if not exists care_invites_active_idx on public.care_invites (professional_id) where revoked_at is null;
alter table public.care_invites enable row level security;
-- El profesional lee sus links. Nadie escribe directo: solo por las funciones de abajo. El admin no los necesita.
drop policy if exists care_invites_professional_select on public.care_invites;
create policy care_invites_professional_select on public.care_invites for select using (professional_id = public.current_professional_id());

-- 2) Vínculos: de qué link vino y si lo cerró el profesional (la persona lo ve en su historial).
alter table public.care_links add column if not exists invite_id uuid references public.care_invites(id) on delete set null;
alter table public.care_links add column if not exists ended_by_professional boolean not null default false;

-- 3) Código: 10 caracteres sin 0/o/1/l/i (31^10 combinaciones), desde bytes de gen_random_uuid (aleatorio criptográfico).
create or replace function public.care_invite_new_code() returns text
language plpgsql volatile set search_path = public as $$
declare a text := '23456789abcdefghjkmnpqrstuvwxyz'; b bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex'); idx int[] := array[0,1,2,3,4,5,9,10,11,12]; r text := ''; i int;
begin
  foreach i in array idx loop r := r || substr(a, 1 + (get_byte(b, i) % 31), 1); end loop;
  return r;
end $$;

-- 4) Profesional: crear (o reemplazar) su link con los datos que pide.
create or replace function public.create_care_invite(p_scopes text[]) returns text
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id(); v_scopes text[]; v_code text;
begin
  if v_prof is null then raise exception 'no es profesional'; end if;
  select coalesce(array_agg(distinct s order by s), '{}') into v_scopes from unnest(coalesce(p_scopes, '{}')) s;
  if cardinality(v_scopes) = 0 then raise exception 'elige al menos un tipo de dato'; end if;
  if not v_scopes <@ array['semaforo','ciclo','lesiones','nutricion','examenes','salud_mental','bitacora','equipo']::text[] then raise exception 'tipo de dato invalido'; end if;
  update public.care_invites set revoked_at = now() where professional_id = v_prof and revoked_at is null;
  loop
    v_code := public.care_invite_new_code();
    exit when not exists (select 1 from public.care_invites where code = v_code);
  end loop;
  insert into public.care_invites (professional_id, code, scopes) values (v_prof, v_code, v_scopes);
  return v_code;
end $$;

-- 5) Profesional: su link activo y cuántas personas se sumaron con él (sin nombres ni datos).
create or replace function public.my_care_invite() returns table (code text, scopes text[], created_at timestamptz, joined int)
language sql stable security definer set search_path = public as $$
  select i.code, i.scopes, i.created_at, (select count(distinct l.patient_id)::int from public.care_links l where l.invite_id = i.id)
  from public.care_invites i
  where i.professional_id = public.current_professional_id() and i.revoked_at is null
$$;

-- 6) Profesional: desactivar su link. Quienes ya se sumaron siguen igual.
create or replace function public.revoke_care_invite() returns void
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id();
begin
  if v_prof is null then raise exception 'no es profesional'; end if;
  update public.care_invites set revoked_at = now() where professional_id = v_prof and revoked_at is null;
end $$;

-- 7) Quien abre el link (con sesión): nombre y rol del profesional, datos pedidos y lo que ya le comparte (si es persona).
--    Link inexistente o desactivado: sin filas. No expone correo ni nada de otras personas.
create or replace function public.care_invite_info(p_code text) returns table (professional_id uuid, name text, role text, scopes text[], current_scopes text[], own boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.role, i.scopes,
    coalesce((select l.scopes from public.care_links l where l.professional_id = p.id and l.patient_id = public.current_patient_id() and l.revoked_at is null), '{}'),
    p.auth_user_id is not distinct from auth.uid()
  from public.care_invites i join public.professionals p on p.id = i.professional_id
  where auth.uid() is not null and i.code = lower(btrim(coalesce(p_code, ''))) and i.revoked_at is null
$$;

-- 8) Persona: aceptar. Solo datos pedidos o que ya compartía con ese profesional; mismo historial que grant_care_link.
create or replace function public.accept_care_invite(p_code text, p_scopes text[], p_consent_version text, p_accepted boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.current_patient_id(); v_inv public.care_invites; v_prev text[]; v_scopes text[];
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if p_accepted is not true then raise exception 'falta aceptación explícita'; end if;
  select * into v_inv from public.care_invites where code = lower(btrim(coalesce(p_code, ''))) and revoked_at is null;
  if v_inv.id is null then raise exception 'link invalido'; end if;
  if exists (select 1 from public.professionals where id = v_inv.professional_id and auth_user_id = auth.uid()) then raise exception 'es tu propio link'; end if;
  if not exists (select 1 from public.consent_texts where version = p_consent_version) then raise exception 'versión de consentimiento inexistente'; end if;
  select coalesce(array_agg(distinct s order by s), '{}') into v_scopes from unnest(coalesce(p_scopes, '{}')) s;
  if cardinality(v_scopes) = 0 then raise exception 'elige al menos un tipo de dato'; end if;
  select scopes into v_prev from public.care_links where patient_id = v_patient and professional_id = v_inv.professional_id and revoked_at is null;
  if not v_scopes <@ (v_inv.scopes || coalesce(v_prev, '{}')) then raise exception 'dato no pedido'; end if;
  update public.care_links set revoked_at = now()
    where patient_id = v_patient and professional_id = v_inv.professional_id and revoked_at is null;
  insert into public.care_links (patient_id, professional_id, scopes, consent_version, consent_accepted_at, invite_id)
    values (v_patient, v_inv.professional_id, v_scopes, p_consent_version, now(), v_inv.id);
  return v_inv.professional_id;
end $$;

-- 9) Profesional: quitar a una persona de su panel (cierra el vínculo; la persona lo ve como cerrado por el profesional).
create or replace function public.end_care_link(p_patient uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id();
begin
  if v_prof is null then raise exception 'no es profesional'; end if;
  update public.care_links set revoked_at = now(), ended_by_professional = true
    where professional_id = v_prof and patient_id = p_patient and revoked_at is null;
  if not found then raise exception 'sin vinculo activo'; end if;
end $$;

-- 10) Mi equipo: suma ended_by_professional (cambia el tipo de retorno, por eso drop).
drop function if exists public.my_care_team();
create function public.my_care_team() returns table (
  link_id uuid, professional_id uuid, name text, role text, email text, has_account boolean,
  scopes text[], consent_version text, granted_at timestamptz, revoked_at timestamptz, ended_by_professional boolean)
language sql stable security definer set search_path = public as $$
  select l.id, p.id, p.name, p.role, p.email, p.auth_user_id is not null, l.scopes, l.consent_version, l.granted_at, l.revoked_at, l.ended_by_professional
  from public.care_links l join public.professionals p on p.id = l.professional_id
  where l.patient_id = public.current_patient_id()
  order by l.granted_at desc
$$;

revoke all on function public.care_invite_new_code() from public, anon, authenticated;
revoke all on function public.create_care_invite(text[]), public.my_care_invite(), public.revoke_care_invite(), public.care_invite_info(text),
  public.accept_care_invite(text, text[], text, boolean), public.end_care_link(uuid), public.my_care_team() from public, anon;
grant execute on function public.create_care_invite(text[]), public.my_care_invite(), public.revoke_care_invite(), public.care_invite_info(text),
  public.accept_care_invite(text, text[], text, boolean), public.end_care_link(uuid), public.my_care_team() to authenticated;
