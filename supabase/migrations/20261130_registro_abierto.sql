-- Registro abierto: cualquier persona o profesional crea su cuenta solo, sin que un admin lo dé de alta.
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261101_organizaciones.sql.
-- Persona: entra con su correo (link o código) y, si no tiene ficha, create_my_bitacora(nombre, acepta, versión).
--   * Si ya existe una fila con su correo sin reclamar (alta hecha por una organización), la reclama: no duplica.
--   * Si no, se crea en la organización "Tok · registro abierto" (slug tok-abierto), que no tiene admins:
--     nadie lee sus datos por ser admin; solo la persona y los profesionales a quienes ella dé permiso.
-- Profesional: entra en equipo.html y, si nadie lo invitó, register_professional(nombre, rol).
--   * Si ya existe con su correo (lo invitó una persona), lo reclama y conserva nombre y rol.
-- Se guarda la aceptación (versión y fecha) en patients / professionals.
-- Fuera de esta migración: límites por plan y cobro (ver plans en el doc de modelo de negocio).

-- 1) Organización para el registro abierto, sin miembros.
insert into public.organizations (name, slug) values ('Tok · registro abierto', 'tok-abierto') on conflict (slug) do nothing;

-- 2) Columnas de alta
alter table public.patients add column if not exists self_registered boolean not null default false;
alter table public.patients add column if not exists terms_version text;
alter table public.patients add column if not exists terms_accepted_at timestamptz;
alter table public.professionals add column if not exists self_registered boolean not null default false;
alter table public.professionals add column if not exists terms_version text;
alter table public.professionals add column if not exists terms_accepted_at timestamptz;

-- 3) Persona: crear (o reclamar) su bitácora
create or replace function public.create_my_bitacora(p_name text, p_accept boolean, p_terms_version text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
  v_org uuid;
begin
  if v_uid is null or v_email = '' then raise exception 'sin sesion'; end if;
  if p_accept is not true then raise exception 'falta aceptacion'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'nombre invalido'; end if;
  if coalesce(btrim(p_terms_version), '') = '' then raise exception 'version invalida'; end if;

  select id into v_id from public.patients where auth_user_id = v_uid;
  if v_id is not null then return v_id; end if;

  update public.patients set auth_user_id = v_uid, terms_version = p_terms_version, terms_accepted_at = now()
    where auth_user_id is null and lower(email) = v_email
    returning id into v_id;
  if v_id is not null then return v_id; end if;

  if exists (select 1 from public.patients where lower(email) = v_email) then raise exception 'correo en uso'; end if;

  select id into v_org from public.organizations where slug = 'tok-abierto';
  insert into public.patients (name, email, auth_user_id, org_id, self_registered, terms_version, terms_accepted_at)
    values (v_name, v_email, v_uid, v_org, true, p_terms_version, now())
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.create_my_bitacora(text, boolean, text) from public, anon;
grant execute on function public.create_my_bitacora(text, boolean, text) to authenticated;

-- 4) Profesional: crear (o reclamar) su cuenta
create or replace function public.register_professional(p_name text, p_role text, p_accept boolean, p_terms_version text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  if v_uid is null or v_email = '' then raise exception 'sin sesion'; end if;
  if p_accept is not true then raise exception 'falta aceptacion'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'nombre invalido'; end if;
  if p_role not in ('medico','entrenador','preparador','psicologo','nutricionista','kinesiologo','familia','otro') then raise exception 'rol invalido'; end if;
  if coalesce(btrim(p_terms_version), '') = '' then raise exception 'version invalida'; end if;

  select id into v_id from public.professionals where auth_user_id = v_uid;
  if v_id is not null then return v_id; end if;

  update public.professionals set auth_user_id = v_uid, terms_version = p_terms_version, terms_accepted_at = now()
    where auth_user_id is null and lower(email) = v_email
    returning id into v_id;
  if v_id is not null then return v_id; end if;

  if exists (select 1 from public.professionals where lower(email) = v_email) then raise exception 'correo en uso'; end if;

  insert into public.professionals (email, name, role, auth_user_id, self_registered, terms_version, terms_accepted_at)
    values (v_email, v_name, p_role, v_uid, true, p_terms_version, now())
    returning id into v_id;
  return v_id;
end $$;
revoke all on function public.register_professional(text, text, boolean, text) from public, anon;
grant execute on function public.register_professional(text, text, boolean, text) to authenticated;
