-- Directorio de profesionales: el profesional arma su ficha pública (foto, título, especialidad, descripción) y la manda a revisión;
-- Manuel o el equipo de Sizigia Lab (tabla admins) la aprueban después de una entrevista o filtro. Solo las aprobadas aparecen en la búsqueda.
-- La persona suma al profesional con grant_care_link (mismo consentimiento y mismo tope de plan que Mi equipo): no hay solicitudes aparte.
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261101_organizaciones.sql (is_platform_admin) y 20261209_limites_plan.sql.
-- Prueba: supabase/tests/directorio.test.mjs (PGlite) y prueba en transacción en Supabase (docs/ESTADO.md "Directorio").
-- Reseñas y valoraciones: decisión de Diego (02-12) para más adelante; no van en esta migración.

-- 1) Ficha. Una por profesional. Nadie escribe directo: solo por las funciones de abajo.
create table if not exists public.directory_profiles (
  professional_id uuid primary key references public.professionals(id) on delete cascade,
  headline text not null default '' check (char_length(headline) <= 80),      -- título: "Kinesióloga, Universidad de Chile"
  specialty text not null default '' check (char_length(specialty) <= 60),    -- especialidad o foco: "Rehabilitación de rodilla"
  bio text not null default '' check (char_length(bio) <= 400),               -- descripción mínima
  city text not null default '' check (char_length(city) <= 60),              -- comuna o ciudad
  modality text not null default 'ambas' check (modality in ('presencial','online','ambas')),
  photo_path text check (photo_path is null or char_length(photo_path) <= 200),
  sis_registry text check (sis_registry is null or char_length(sis_registry) <= 40), -- N° en el Registro de Prestadores (opcional; los coaches no tienen)
  sis_verified boolean not null default false,                                -- lo marca quien revisa, después de buscarlo en el registro
  status text not null default 'borrador' check (status in ('borrador','en_revision','publicado','rechazado','pausado')),
  review_note text check (review_note is null or char_length(review_note) <= 400),
  reviewed_by text,
  reviewed_at timestamptz,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists directory_profiles_status_idx on public.directory_profiles (status);
alter table public.directory_profiles enable row level security;
drop policy if exists directory_profiles_own_select on public.directory_profiles;
create policy directory_profiles_own_select on public.directory_profiles for select using (professional_id = public.current_professional_id());
drop policy if exists directory_profiles_platform_select on public.directory_profiles;
create policy directory_profiles_platform_select on public.directory_profiles for select using (public.is_platform_admin());

-- 2) Fotos: bucket público (la foto es pública una vez publicada). Cada profesional sube solo a su carpeta (auth.uid()).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('directorio', 'directorio', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists directorio_insert on storage.objects;
create policy directorio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'directorio' and (storage.foldername(name))[1] = auth.uid()::text and public.current_professional_id() is not null);
drop policy if exists directorio_update on storage.objects;
create policy directorio_update on storage.objects for update to authenticated
  using (bucket_id = 'directorio' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists directorio_delete on storage.objects;
create policy directorio_delete on storage.objects for delete to authenticated
  using (bucket_id = 'directorio' and (storage.foldername(name))[1] = auth.uid()::text);

-- 3) Profesional: su ficha (o nada si no la ha creado).
create or replace function public.my_directory_profile() returns table (
  headline text, specialty text, bio text, city text, modality text, photo_path text, sis_registry text, sis_verified boolean,
  status text, review_note text, reviewed_at timestamptz, submitted_at timestamptz, updated_at timestamptz, name text, role text)
language sql stable security definer set search_path = public as $$
  select d.headline, d.specialty, d.bio, d.city, d.modality, d.photo_path, d.sis_registry, d.sis_verified,
    d.status, d.review_note, d.reviewed_at, d.submitted_at, d.updated_at, p.name, p.role
  from public.directory_profiles d join public.professionals p on p.id = d.professional_id
  where d.professional_id = public.current_professional_id()
$$;

-- 4) Profesional: guardar. Si estaba publicada, el cambio vuelve a revisión (deja de verse hasta que se apruebe);
--    si estaba rechazada, vuelve a borrador. El registro de la Superintendencia, si cambia, se vuelve a verificar.
create or replace function public.save_my_directory_profile(p_headline text, p_specialty text, p_bio text, p_city text, p_modality text, p_photo_path text, p_sis_registry text)
returns text language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id(); v_old public.directory_profiles; v_status text; v_reg text := nullif(btrim(coalesce(p_sis_registry, '')), ''); v_photo text := nullif(btrim(coalesce(p_photo_path, '')), '');
begin
  if v_prof is null then raise exception 'no es profesional'; end if;
  if (select role from public.professionals where id = v_prof) = 'familia' then raise exception 'rol sin directorio'; end if;
  if coalesce(p_modality, '') not in ('presencial','online','ambas') then raise exception 'modalidad invalida'; end if;
  if v_photo is not null and v_photo not like auth.uid()::text || '/%' then raise exception 'foto invalida'; end if;
  select * into v_old from public.directory_profiles where professional_id = v_prof for update;
  v_status := case when v_old.status = 'publicado' or v_old.status = 'pausado' then 'en_revision'
                   when v_old.status = 'en_revision' then 'en_revision'
                   else 'borrador' end;
  insert into public.directory_profiles as d (professional_id, headline, specialty, bio, city, modality, photo_path, sis_registry, status, submitted_at)
  values (v_prof, btrim(coalesce(p_headline, '')), btrim(coalesce(p_specialty, '')), btrim(coalesce(p_bio, '')), btrim(coalesce(p_city, '')), p_modality, v_photo, v_reg, v_status,
          case when v_status = 'en_revision' then now() end)
  on conflict (professional_id) do update set
    headline = excluded.headline, specialty = excluded.specialty, bio = excluded.bio, city = excluded.city, modality = excluded.modality,
    photo_path = excluded.photo_path, sis_registry = excluded.sis_registry,
    sis_verified = d.sis_verified and d.sis_registry is not distinct from excluded.sis_registry,
    status = v_status, submitted_at = case when v_status = 'en_revision' then now() else d.submitted_at end, updated_at = now();
  return v_status;
end $$;

-- 5) Profesional: mandar a revisión. Exige lo mínimo para que la ficha sirva: foto, título, especialidad, descripción y comuna.
create or replace function public.submit_my_directory_profile() returns void
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id(); v public.directory_profiles;
begin
  if v_prof is null then raise exception 'no es profesional'; end if;
  select * into v from public.directory_profiles where professional_id = v_prof for update;
  if v.professional_id is null then raise exception 'sin ficha'; end if;
  if v.status not in ('borrador','rechazado') then raise exception 'ya enviada'; end if;
  if v.photo_path is null or char_length(v.headline) < 3 or char_length(v.specialty) < 3 or char_length(v.bio) < 40 or char_length(v.city) < 2 then raise exception 'ficha incompleta'; end if;
  update public.directory_profiles set status = 'en_revision', submitted_at = now(), updated_at = now() where professional_id = v_prof;
end $$;

-- 6) Profesional: ocultarse un tiempo (vacaciones, agenda llena) y volver sin pasar de nuevo por revisión.
create or replace function public.pause_my_directory_profile(p_paused boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id();
begin
  if v_prof is null then raise exception 'no es profesional'; end if;
  update public.directory_profiles set status = case when p_paused then 'pausado' else 'publicado' end, updated_at = now()
    where professional_id = v_prof and status = case when p_paused then 'publicado' else 'pausado' end;
  if not found then raise exception 'estado invalido'; end if;
end $$;

-- 7) Búsqueda: solo fichas publicadas, solo con sesión. Sin correo. Dice si la persona ya lo tiene en su equipo
--    y si el profesional no tiene cupo para ella (mismo cálculo que care_invite_info).
create or replace function public.directory_search(p_role text default null, p_text text default null, p_online boolean default false)
returns table (professional_id uuid, name text, role text, headline text, specialty text, bio text, city text, modality text,
  photo_path text, sis_verified boolean, in_team boolean, no_room boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.role, d.headline, d.specialty, d.bio, d.city, d.modality, d.photo_path, d.sis_verified,
    exists (select 1 from public.care_links l where l.professional_id = p.id and l.patient_id = public.current_patient_id() and l.revoked_at is null),
    public.current_patient_id() is not null
      and not exists (select 1 from public.care_links l where l.professional_id = p.id and l.patient_id = public.current_patient_id() and l.revoked_at is null)
      and public.care_plan_counts(public.current_patient_id())
      and coalesce(public.prof_plan_people(p.id) >= public.prof_plan_cap(p.id), false)
  from public.directory_profiles d join public.professionals p on p.id = d.professional_id
  where auth.uid() is not null and d.status = 'publicado'
    and (nullif(p_role, '') is null or p.role = p_role)
    and (not coalesce(p_online, false) or d.modality in ('online','ambas'))
    and (nullif(btrim(coalesce(p_text, '')), '') is null
         or (p.name || ' ' || d.headline || ' ' || d.specialty || ' ' || d.city || ' ' || d.bio) ilike '%' || replace(replace(replace(btrim(p_text), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  order by d.sis_verified desc, d.reviewed_at desc nulls last
  limit 60
$$;

-- 8) Revisión (Manuel o el equipo, tabla admins): fichas por revisar primero, luego el resto. Incluye el correo para coordinar la entrevista.
create or replace function public.directory_review_queue() returns table (
  professional_id uuid, name text, email text, role text, headline text, specialty text, bio text, city text, modality text,
  photo_path text, sis_registry text, sis_verified boolean, status text, review_note text, reviewed_by text, reviewed_at timestamptz, submitted_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'sin permiso'; end if;
  return query select p.id, p.name, p.email, p.role, d.headline, d.specialty, d.bio, d.city, d.modality, d.photo_path, d.sis_registry, d.sis_verified,
      d.status, d.review_note, d.reviewed_by, d.reviewed_at, d.submitted_at
    from public.directory_profiles d join public.professionals p on p.id = d.professional_id
    where d.status <> 'borrador'
    order by (d.status = 'en_revision') desc, d.submitted_at asc nulls last;
end $$;

-- 9) Revisión: aprobar (publica) o rechazar con motivo (el profesional lo ve). También sirve para bajar una ficha ya publicada.
create or replace function public.review_directory_profile(p_professional uuid, p_approve boolean, p_note text, p_sis_verified boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_note text := nullif(btrim(coalesce(p_note, '')), ''); v public.directory_profiles;
begin
  if not public.is_platform_admin() then raise exception 'sin permiso'; end if;
  select * into v from public.directory_profiles where professional_id = p_professional for update;
  if v.professional_id is null then raise exception 'sin ficha'; end if;
  if v.status not in ('en_revision','publicado','pausado') then raise exception 'estado invalido'; end if;
  if not p_approve and v_note is null then raise exception 'falta motivo'; end if;
  if p_approve and v.status <> 'en_revision' then raise exception 'estado invalido'; end if;
  update public.directory_profiles set
    status = case when p_approve then 'publicado' else 'rechazado' end,
    sis_verified = p_approve and coalesce(p_sis_verified, false) and v.sis_registry is not null,
    review_note = v_note, reviewed_by = (select email from auth.users where id = auth.uid()), reviewed_at = now(), updated_at = now()
  where professional_id = p_professional;
end $$;

revoke all on function public.my_directory_profile(), public.save_my_directory_profile(text, text, text, text, text, text, text),
  public.submit_my_directory_profile(), public.pause_my_directory_profile(boolean), public.directory_search(text, text, boolean),
  public.directory_review_queue(), public.review_directory_profile(uuid, boolean, text, boolean) from public, anon;
grant execute on function public.my_directory_profile(), public.save_my_directory_profile(text, text, text, text, text, text, text),
  public.submit_my_directory_profile(), public.pause_my_directory_profile(boolean), public.directory_search(text, text, boolean),
  public.directory_review_queue(), public.review_directory_profile(uuid, boolean, text, boolean) to authenticated;
