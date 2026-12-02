-- Límites por plan del profesional (sin cobro todavía). Decisión de Diego del 02-12:
--   * Gratis: 2 personas, para siempre, sin prueba por días. Planes pagados: 15, 30, 50, 100 y "Pro +" (sin tope).
--   * Cuenta: personas con vínculo activo con el profesional que llegaron solas (organización tok-abierto).
--     Las personas de una organización no cuentan (regla copiada de Gymly, docs/PRODUCTO.md).
--   * Cambiar permisos de un vínculo activo no cuenta como persona nueva.
--   * Si el plan baja y el profesional queda sobre el tope, se pausan todas las personas que cuentan (deja de ver sus datos)
--     y él elige a quién mantener dentro del tope nuevo (90 días para elegir). La persona ve "pausado" y puede no volver.
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261101_organizaciones.sql, 20261130_registro_abierto.sql y
-- 20261208_invitacion_profesional.sql. Prueba: supabase/tests/limites_plan.test.mjs (PGlite) y prueba en transacción (docs/ESTADO.md).

-- 1) Catálogo de planes. max_people null = sin tope. Todos lo leen; nadie lo escribe desde la app.
create table if not exists public.plans (
  code text primary key check (code ~ '^[a-z0-9]{2,12}$'),
  name text not null,
  max_people int check (max_people is null or max_people > 0),
  sort int not null default 0
);
insert into public.plans (code, name, max_people, sort) values
  ('gratis', 'Gratis', 2, 0), ('p15', 'Pro 15', 15, 1), ('p30', 'Pro 30', 30, 2),
  ('p50', 'Pro 50', 50, 3), ('p100', 'Pro 100', 100, 4), ('pmas', 'Pro +', null, 5)
on conflict (code) do update set name = excluded.name, max_people = excluded.max_people, sort = excluded.sort;
alter table public.plans enable row level security;
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select using (auth.uid() is not null);

-- 2) Plan de cada profesional. Sin fila = Gratis. Tabla aparte de professionals porque el admin de una organización
--    puede editar a sus profesionales (professionals_admin_update) y no debe poder subirles el plan.
create table if not exists public.professional_plans (
  professional_id uuid primary key references public.professionals(id) on delete cascade,
  plan text not null references public.plans(code),
  changed_at timestamptz not null default now()
);
alter table public.professional_plans enable row level security;
drop policy if exists professional_plans_own on public.professional_plans;
create policy professional_plans_own on public.professional_plans for select using (professional_id = public.current_professional_id());

-- 3) Vínculos: pausado por el plan y, si la persona dijo que no, cuándo (ya no se puede reactivar).
alter table public.care_links add column if not exists ended_by_plan boolean not null default false;
alter table public.care_links add column if not exists plan_declined_at timestamptz;

-- 4) Funciones internas (la app no las llama).
create or replace function public.care_plan_counts(p_patient uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.patients pa join public.organizations o on o.id = pa.org_id where pa.id = p_patient and o.slug = 'tok-abierto')
$$;
create or replace function public.prof_plan_cap(p_prof uuid) returns int
language sql stable security definer set search_path = public as $$
  select pl.max_people from public.plans pl where pl.code = coalesce((select plan from public.professional_plans where professional_id = p_prof), 'gratis')
$$;
create or replace function public.prof_plan_people(p_prof uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(distinct l.patient_id)::int from public.care_links l
  where l.professional_id = p_prof and l.revoked_at is null and public.care_plan_counts(l.patient_id)
$$;
-- Revisa el cupo antes de abrir un vínculo. Bloquea por profesional para que dos aceptaciones simultáneas no pasen el tope.
create or replace function public.care_plan_check(p_prof uuid, p_patient uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_cap int;
begin
  perform pg_advisory_xact_lock(hashtext('care_plan:' || p_prof::text));
  if exists (select 1 from public.care_links where patient_id = p_patient and professional_id = p_prof and revoked_at is null) then return; end if;
  if not public.care_plan_counts(p_patient) then return; end if;
  v_cap := public.prof_plan_cap(p_prof);
  if v_cap is not null and public.prof_plan_people(p_prof) >= v_cap then raise exception 'cupo lleno'; end if;
end $$;
-- Vínculo pausado por el plan que el profesional todavía puede reactivar: el último de esa persona con él, sin vínculo
-- posterior, sin "no" de la persona y de los últimos 90 días.
create or replace function public.care_plan_paused(p_prof uuid) returns setof public.care_links
language sql stable security definer set search_path = public as $$
  select l.* from public.care_links l
  where l.professional_id = p_prof and l.ended_by_plan and l.plan_declined_at is null
    and l.revoked_at > now() - interval '90 days'
    and not exists (select 1 from public.care_links l2 where l2.patient_id = l.patient_id and l2.professional_id = l.professional_id and l2.granted_at > l.granted_at)
$$;

-- 5) Conceder o cambiar permisos (Mi equipo): igual que 20261023, con el cupo del profesional.
create or replace function public.grant_care_link(p_professional uuid, p_scopes text[], p_consent_version text, p_accepted boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.current_patient_id();
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if p_accepted is not true then raise exception 'falta aceptación explícita'; end if;
  if coalesce(cardinality(p_scopes), 0) = 0 then raise exception 'elige al menos un tipo de dato'; end if;
  if not exists (select 1 from public.consent_texts where version = p_consent_version) then raise exception 'versión de consentimiento inexistente'; end if;
  if not exists (select 1 from public.professionals where id = p_professional) then raise exception 'profesional inexistente'; end if;
  perform public.care_plan_check(p_professional, v_patient);
  update public.care_links set revoked_at = now()
    where patient_id = v_patient and professional_id = p_professional and revoked_at is null;
  insert into public.care_links (patient_id, professional_id, scopes, consent_version, consent_accepted_at)
    values (v_patient, p_professional, p_scopes, p_consent_version, now());
end $$;

-- 6) Aceptar invitación: igual que 20261208, con el cupo del profesional.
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
  perform public.care_plan_check(v_inv.professional_id, v_patient);
  update public.care_links set revoked_at = now()
    where patient_id = v_patient and professional_id = v_inv.professional_id and revoked_at is null;
  insert into public.care_links (patient_id, professional_id, scopes, consent_version, consent_accepted_at, invite_id)
    values (v_patient, v_inv.professional_id, v_scopes, p_consent_version, now(), v_inv.id);
  return v_inv.professional_id;
end $$;

-- 7) Info de la invitación: suma "no_room" (la persona sabría antes de elegir datos que no hay cupo). Cambia el retorno: drop.
drop function if exists public.care_invite_info(text);
create function public.care_invite_info(p_code text) returns table (professional_id uuid, name text, role text, scopes text[], current_scopes text[], own boolean, no_room boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.role, i.scopes,
    coalesce((select l.scopes from public.care_links l where l.professional_id = p.id and l.patient_id = public.current_patient_id() and l.revoked_at is null), '{}'),
    p.auth_user_id is not distinct from auth.uid(),
    public.current_patient_id() is not null
      and not exists (select 1 from public.care_links l where l.professional_id = p.id and l.patient_id = public.current_patient_id() and l.revoked_at is null)
      and public.care_plan_counts(public.current_patient_id())
      and coalesce(public.prof_plan_people(p.id) >= public.prof_plan_cap(p.id), false)
  from public.care_invites i join public.professionals p on p.id = i.professional_id
  where auth.uid() is not null and i.code = lower(btrim(coalesce(p_code, ''))) and i.revoked_at is null
$$;

-- 8) Profesional: su plan, cuántas personas cuentan y cuántas tiene pausadas por el plan.
create or replace function public.my_plan() returns table (plan text, name text, max_people int, people int, paused int)
language sql stable security definer set search_path = public as $$
  select pl.code, pl.name, pl.max_people, public.prof_plan_people(v.id), (select count(*)::int from public.care_plan_paused(v.id))
  from (select public.current_professional_id() id) v
  join public.plans pl on pl.code = coalesce((select plan from public.professional_plans where professional_id = v.id), 'gratis')
  where v.id is not null
$$;

-- 9) Profesional: personas pausadas por el plan (nombre y datos que compartía; sin datos de salud).
create or replace function public.plan_paused_people() returns table (patient_id uuid, name text, scopes text[], paused_at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.patient_id, pa.name, l.scopes, l.revoked_at
  from public.care_plan_paused(public.current_professional_id()) l join public.patients pa on pa.id = l.patient_id
  order by pa.name
$$;

-- 10) Profesional: mantener a una persona pausada (dentro del cupo). Reabre con los mismos permisos y consentimiento.
create or replace function public.restore_plan_link(p_patient uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id(); v_l public.care_links;
begin
  if v_prof is null then raise exception 'no es profesional'; end if;
  select * into v_l from public.care_plan_paused(v_prof) where patient_id = p_patient;
  if v_l.id is null then raise exception 'sin pausa'; end if;
  perform public.care_plan_check(v_prof, p_patient);
  insert into public.care_links (patient_id, professional_id, scopes, consent_version, consent_accepted_at, invite_id)
    values (v_l.patient_id, v_prof, v_l.scopes, v_l.consent_version, v_l.consent_accepted_at, v_l.invite_id);
end $$;

-- 11) Persona: retirar el acceso. Si estaba pausado por el plan, queda el "no" y el profesional ya no puede reactivarlo.
create or replace function public.revoke_care_link(p_professional uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.current_patient_id();
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  update public.care_links set revoked_at = now()
    where patient_id = v_patient and professional_id = p_professional and revoked_at is null;
  update public.care_links set plan_declined_at = now()
    where patient_id = v_patient and professional_id = p_professional and ended_by_plan and plan_declined_at is null;
end $$;

-- 12) Cambiar el plan (solo desde SQL Editor; sin cobro todavía). Si queda sobre el tope, pausa a todas las personas que cuentan.
--     Devuelve cuántas quedaron pausadas. Ejemplo: select public.set_professional_plan('<id>', 'p15');
create or replace function public.set_professional_plan(p_prof uuid, p_plan text) returns int
language plpgsql security definer set search_path = public as $$
declare v_cap int; v_n int := 0;
begin
  if not exists (select 1 from public.plans where code = p_plan) then raise exception 'plan inexistente'; end if;
  if not exists (select 1 from public.professionals where id = p_prof) then raise exception 'profesional inexistente'; end if;
  perform pg_advisory_xact_lock(hashtext('care_plan:' || p_prof::text));
  insert into public.professional_plans (professional_id, plan, changed_at) values (p_prof, p_plan, now())
    on conflict (professional_id) do update set plan = excluded.plan, changed_at = now();
  v_cap := public.prof_plan_cap(p_prof);
  if v_cap is not null and public.prof_plan_people(p_prof) > v_cap then
    update public.care_links set revoked_at = now(), ended_by_plan = true
      where professional_id = p_prof and revoked_at is null and public.care_plan_counts(patient_id);
    get diagnostics v_n = row_count;
  end if;
  return v_n;
end $$;

-- 13) Mi equipo: suma ended_by_plan y plan_declined_at (cambia el retorno: drop).
drop function if exists public.my_care_team();
create function public.my_care_team() returns table (
  link_id uuid, professional_id uuid, name text, role text, email text, has_account boolean,
  scopes text[], consent_version text, granted_at timestamptz, revoked_at timestamptz, ended_by_professional boolean,
  ended_by_plan boolean, plan_declined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, p.id, p.name, p.role, p.email, p.auth_user_id is not null, l.scopes, l.consent_version, l.granted_at, l.revoked_at,
    l.ended_by_professional, l.ended_by_plan, l.plan_declined_at
  from public.care_links l join public.professionals p on p.id = l.professional_id
  where l.patient_id = public.current_patient_id()
  order by l.granted_at desc
$$;

revoke all on function public.care_plan_counts(uuid), public.prof_plan_cap(uuid), public.prof_plan_people(uuid), public.care_plan_check(uuid, uuid),
  public.care_plan_paused(uuid), public.set_professional_plan(uuid, text) from public, anon, authenticated;
revoke all on function public.grant_care_link(uuid, text[], text, boolean), public.accept_care_invite(text, text[], text, boolean), public.care_invite_info(text),
  public.my_plan(), public.plan_paused_people(), public.restore_plan_link(uuid), public.revoke_care_link(uuid), public.my_care_team() from public, anon;
grant execute on function public.grant_care_link(uuid, text[], text, boolean), public.accept_care_invite(text, text[], text, boolean), public.care_invite_info(text),
  public.my_plan(), public.plan_paused_people(), public.restore_plan_link(uuid), public.revoke_care_link(uuid), public.my_care_team() to authenticated;
