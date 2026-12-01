-- Registro único con dos mundos (29-11, decisión de Diego).
-- 1) Todos responden el mismo registro diario (athlete_logs) y ahora también el estrés.
-- 2) "¿Cómo entrenas hoy?" (patients.training_style) define el mundo: 'competitivo' = deportista (semáforo con reglas de carga);
--    'salud' y 'poco' = público general (mismo registro, semáforo sin reglas de carga). Sin dato = deportista (como hasta ahora).
-- Lo responde la persona en su perfil (set_my_profile_v3); lo puede corregir el admin o un profesional con permiso 'semaforo'
-- (set_training_style), y cada cambio deja entrada en la bitácora.
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261201_perfil.sql, 20261025_panel_coach.sql y 20261101_organizaciones.sql.
-- Listas sincronizadas con TRAINING de assets/perfil.js.

alter table public.athlete_logs add column if not exists stress smallint;
alter table public.athlete_logs drop constraint if exists athlete_logs_stress_check;
alter table public.athlete_logs add constraint athlete_logs_stress_check check (stress is null or stress between 1 and 10);

alter table public.patients add column if not exists training_style text;
alter table public.patients drop constraint if exists patients_training_style_check;
alter table public.patients add constraint patients_training_style_check check (training_style is null or training_style in ('competitivo','salud','poco'));

-- Perfil completo con la pregunta nueva. set_my_profile_v2 queda por compatibilidad (no toca training_style).
create or replace function public.set_my_profile_v3(p_sex text, p_tracks_cycle boolean, p_birth_year integer, p_country text, p_goal text,
  p_activity_level text, p_training_style text) returns void
language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.current_patient_id(); v_old text;
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if p_training_style is null or p_training_style not in ('competitivo','salud','poco') then raise exception 'entrenamiento invalido'; end if;
  select training_style into v_old from public.patients where id = v_patient;
  perform public.set_my_profile_v2(p_sex, p_tracks_cycle, p_birth_year, p_country, p_goal, p_activity_level);
  update public.patients set training_style = p_training_style where id = v_patient;
  if v_old is distinct from p_training_style then
    insert into public.journal_entries (patient_id, entry_date, kind, title, body, author_kind, scope)
      values (v_patient, current_date, 'plan', 'Cómo entrena: ' || public.training_style_label(p_training_style),
        public.training_style_body(p_training_style), 'paciente', 'bitacora');
  end if;
end $$;

create or replace function public.training_style_label(p text) returns text language sql immutable as $$
  select case p when 'competitivo' then 'compite o entrena con plan y entrenador' when 'salud' then 'entrena por su cuenta, por salud'
    when 'poco' then 'entrena poco o nada' else 'sin dato' end $$;
create or replace function public.training_style_body(p text) returns text language sql immutable as $$
  select case when p = 'competitivo' then 'Semáforo deportivo: incluye la carga de entrenamiento.'
    else 'Semáforo general: sueño, fatiga, ánimo, estrés y dolor, sin reglas de carga.' end $$;

-- El admin o un profesional con permiso 'semaforo' corrige cómo entrena la persona.
create or replace function public.set_training_style(p_patient uuid, p_training_style text) returns void
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id(); v_by text; v_prof_name text; v_old text;
begin
  if p_patient is null then raise exception 'falta la persona'; end if;
  if p_patient = public.current_patient_id() then v_by := 'paciente';
  elsif public.is_patient_admin(p_patient) then v_by := 'admin';
  elsif v_prof is not null and exists (select 1 from public.care_links l where l.professional_id = v_prof and l.patient_id = p_patient
      and l.revoked_at is null and 'semaforo' = any (l.scopes)) then v_by := 'profesional';
  else raise exception 'sin permiso'; end if;
  if p_training_style is null or p_training_style not in ('competitivo','salud','poco') then raise exception 'entrenamiento invalido'; end if;
  select training_style into v_old from public.patients where id = p_patient;
  if v_old is not distinct from p_training_style then return; end if;
  update public.patients set training_style = p_training_style where id = p_patient;
  if v_by = 'profesional' then select name into v_prof_name from public.professionals where id = v_prof; end if;
  insert into public.journal_entries (patient_id, entry_date, kind, title, body, author_kind, author_professional_id, scope)
    values (p_patient, current_date, 'plan', 'Cómo entrena: ' || public.training_style_label(p_training_style),
      public.training_style_body(p_training_style) || case when v_prof_name is not null then ' Definido por ' || v_prof_name || '.' else '' end,
      v_by, case when v_by = 'profesional' then v_prof end, 'bitacora');
end $$;

-- coach_feed_v2(): igual que en 20261025 más el estrés del registro y training_style.
create or replace function public.coach_feed_v2() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id();
begin
  if v_prof is null then return '[]'::jsonb; end if;
  insert into public.access_log (professional_id, patient_id, scope)
    select v_prof, l.patient_id, 'semaforo' from public.care_links l
    where l.professional_id = v_prof and l.revoked_at is null and 'semaforo' = any (l.scopes);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'patient_id', pt.id, 'patient_name', pt.name, 'training_style', pt.training_style,
      'mode', coalesce(s.mode, 'deportivo'), 'frequency', coalesce(s.frequency, 'diaria'), 'habits', coalesce(s.habits, '{}'),
      'athlete', coalesce((select jsonb_agg(jsonb_build_object('log_date', a.log_date, 'sleep_hours', a.sleep_hours, 'sleep_quality', a.sleep_quality,
          'fatigue', a.fatigue, 'mood', a.mood, 'stress', a.stress, 'pain_level', a.pain_level, 'pain_zone', a.pain_zone, 'trained', a.trained,
          'session_rpe', a.session_rpe, 'session_minutes', a.session_minutes) order by a.log_date)
        from public.athlete_logs a where a.patient_id = pt.id and a.log_date >= current_date - 60), '[]'::jsonb),
      'wellness', coalesce((select jsonb_agg(jsonb_build_object('period', w.period, 'log_date', w.log_date, 'energy', w.energy,
          'sleep_hours', w.sleep_hours, 'sleep_quality', w.sleep_quality, 'stress', w.stress, 'habits', w.habits) order by w.log_date)
        from public.wellness_logs w where w.patient_id = pt.id and w.log_date >= current_date - 90), '[]'::jsonb),
      'last_contact', (select jsonb_build_object('at', c.contacted_at, 'template', c.template) from public.coach_contacts c
        where c.professional_id = v_prof and c.patient_id = pt.id order by c.contacted_at desc limit 1)
    ) order by pt.name)
    from public.care_links l
    join public.patients pt on pt.id = l.patient_id
    left join public.log_settings s on s.patient_id = pt.id
    where l.professional_id = v_prof and l.revoked_at is null and 'semaforo' = any (l.scopes)), '[]'::jsonb);
end $$;

revoke all on function public.set_my_profile_v3(text, boolean, integer, text, text, text, text), public.set_training_style(uuid, text) from public, anon;
grant execute on function public.set_my_profile_v3(text, boolean, integer, text, text, text, text), public.set_training_style(uuid, text) to authenticated;
