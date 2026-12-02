-- Registro de accesos del admin (02-12). Bloqueante 1 de docs/PRODUCTO.md: el admin leía datos de salud por RLS
-- directo, sin dejar rastro en access_log. Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261101_organizaciones.sql.
-- Ahora:
--   * access_log admite al admin: professional_id pasa a opcional, se suman admin_email y org_id; cada fila es de un
--     profesional o de un admin, nunca de los dos.
--   * El admin lee datos de salud solo por funciones que registran el acceso: admin_feed() (semáforo, constancia y fecha del
--     último examen de todas las personas activas de su organización), admin_checkins() y admin_exam_dates() (una persona).
--   * Se quitan las políticas de lectura directa del admin sobre datos de salud. Quedan las de su operación: patients,
--     program_days, patient_logins, patient_objectives, templates, professionals, care_links, coach_contacts, access_log
--     y transcripts (las notas de consulta que escribe el propio admin; ver docs/ESTADO.md).
--   * my_access_log() muestra también los accesos del admin a la persona: "<organización> (administración)".
-- Regla 4: ninguna función de aquí devuelve ciclo ni salud mental.

-- 1) access_log: profesional o admin
alter table public.access_log alter column professional_id drop not null;
alter table public.access_log add column if not exists admin_email text;
alter table public.access_log add column if not exists org_id uuid references public.organizations(id) on delete set null;
alter table public.access_log drop constraint if exists access_log_actor;
alter table public.access_log add constraint access_log_actor check ((professional_id is null) <> (admin_email is null));

-- Interna: una fila por persona de la lista que sea de una organización del admin. No se expone a la app.
create or replace function public.admin_log_access(p_patients uuid[], p_scope text) returns integer
language plpgsql security definer set search_path = public as $$
declare v_email text; v_n integer;
begin
  select lower(u.email) into v_email from auth.users u where u.id = auth.uid();
  if v_email is null then raise exception 'sin sesion'; end if;
  insert into public.access_log (admin_email, org_id, patient_id, scope)
    select v_email, p.org_id, p.id, p_scope from public.patients p
    where p.id = any (coalesce(p_patients, '{}')) and p.org_id in (select public.my_org_ids());
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 2) Estado de la organización: misma forma que coach_feed_v2() más check-ins de 7 días y último examen.
--    p_today: el día local de quien mira (Chile), para que la ventana de 7 días coincida con la pantalla.
create or replace function public.admin_feed(p_today date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ids uuid[]; v_today date := coalesce(p_today, current_date);
begin
  if not public.is_admin() then raise exception 'sin permiso'; end if;
  select coalesce(array_agg(p.id), '{}') into v_ids from public.patients p
    where p.org_id in (select public.my_org_ids()) and not p.archived;
  if cardinality(v_ids) = 0 then return '[]'::jsonb; end if;
  perform public.admin_log_access(v_ids, 'semaforo');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'patient_id', pt.id, 'patient_name', pt.name, 'training_style', pt.training_style,
      'mode', coalesce(s.mode, 'deportivo'), 'frequency', coalesce(s.frequency, 'diaria'), 'habits', coalesce(s.habits, '{}'),
      'athlete', coalesce((select jsonb_agg(jsonb_build_object('log_date', a.log_date, 'sleep_hours', a.sleep_hours, 'sleep_quality', a.sleep_quality,
          'fatigue', a.fatigue, 'mood', a.mood, 'stress', a.stress, 'pain_level', a.pain_level, 'pain_zone', a.pain_zone, 'trained', a.trained,
          'session_rpe', a.session_rpe, 'session_minutes', a.session_minutes) order by a.log_date)
        from public.athlete_logs a where a.patient_id = pt.id and a.log_date >= v_today - 60), '[]'::jsonb),
      'wellness', coalesce((select jsonb_agg(jsonb_build_object('period', w.period, 'log_date', w.log_date, 'energy', w.energy,
          'sleep_hours', w.sleep_hours, 'sleep_quality', w.sleep_quality, 'stress', w.stress, 'habits', w.habits) order by w.log_date)
        from public.wellness_logs w where w.patient_id = pt.id and w.log_date >= v_today - 90), '[]'::jsonb),
      'checkin_dates', coalesce((select jsonb_agg(distinct c.entry_date) from public.checkins c
        where c.patient_id = pt.id and c.entry_date >= v_today - 6), '[]'::jsonb),
      'last_exam', (select max(e.exam_date) from public.patient_exams e where e.patient_id = pt.id)
    ) order by pt.name)
    from public.patients pt left join public.log_settings s on s.patient_id = pt.id
    where pt.id = any (v_ids)), '[]'::jsonb);
end $$;

-- 3) Una persona: check-ins (todos o los últimos p_limit) y fechas de exámenes.
create or replace function public.admin_checkins(p_patient uuid, p_limit integer default null) returns setof public.checkins
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_patient_admin(p_patient) then raise exception 'sin permiso'; end if;
  perform public.admin_log_access(array[p_patient], 'checkins');
  return query select * from public.checkins c where c.patient_id = p_patient
    order by c.entry_date desc limit case when p_limit is null then null else least(greatest(p_limit, 1), 500) end;
end $$;

create or replace function public.admin_exam_dates(p_patient uuid) returns table (exam_date date)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_patient_admin(p_patient) then raise exception 'sin permiso'; end if;
  perform public.admin_log_access(array[p_patient], 'examenes');
  return query select e.exam_date from public.patient_exams e where e.patient_id = p_patient order by e.exam_date desc;
end $$;

-- 4) Sin lectura directa del admin sobre datos de salud (las escrituras del admin siguen por sus funciones).
drop policy if exists athlete_logs_admin_select on public.athlete_logs;
drop policy if exists biomarker_admin_select on public.biomarker_results;
drop policy if exists checkins_admin_read on public.checkins;
drop policy if exists documents_admin_select on public.documents;
drop policy if exists injuries_admin_all on public.injuries;
drop policy if exists injury_pain_admin_all on public.injury_pain_logs;
drop policy if exists journal_admin_select on public.journal_entries;
drop policy if exists log_settings_admin_select on public.log_settings;
drop policy if exists meal_logs_admin_select on public.meal_logs;
drop policy if exists measurements_admin_read on public.measurements;
drop policy if exists nutrition_plans_admin_select on public.nutrition_plans;
drop policy if exists patient_exams_admin_all on public.patient_exams;
drop policy if exists wellness_logs_admin_select on public.wellness_logs;
drop policy if exists documentos_admin_all on storage.objects;
drop policy if exists patient_exams_admin_all on storage.objects;

-- 5) La persona ve también los accesos del admin. Misma firma que en 20261023_mi_equipo.sql.
create or replace function public.my_access_log(p_limit int default 200) returns table (accessed_at timestamptz, name text, role text, scope text)
language sql stable security definer set search_path = public as $$
  select a.accessed_at, coalesce(p.name, o.name, 'Tu organización'), coalesce(p.role, 'administración'), a.scope
  from public.access_log a
  left join public.professionals p on p.id = a.professional_id
  left join public.organizations o on o.id = a.org_id
  where a.patient_id = public.current_patient_id()
  order by a.accessed_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;

revoke all on function public.admin_log_access(uuid[], text) from public, anon, authenticated;
revoke all on function public.admin_feed(date), public.admin_checkins(uuid, integer), public.admin_exam_dates(uuid) from public, anon;
grant execute on function public.admin_feed(date), public.admin_checkins(uuid, integer), public.admin_exam_dates(uuid) to authenticated;
revoke all on function public.my_access_log(int) from public, anon;
grant execute on function public.my_access_log(int) to authenticated;
