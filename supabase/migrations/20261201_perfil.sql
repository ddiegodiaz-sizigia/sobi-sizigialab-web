-- Perfil de la persona: año de nacimiento, país, objetivo principal y actividad física actual (el sexo ya existía).
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261020_bitacora_sexo_ciclo.sql y current_patient_id().
-- Las listas de objetivo y actividad están sincronizadas con GOALS y ACTIVITY de assets/perfil.js.
alter table public.patients add column if not exists birth_year smallint;
alter table public.patients add column if not exists country text;
alter table public.patients add column if not exists goal text;
alter table public.patients add column if not exists activity_level text;
alter table public.patients drop constraint if exists patients_birth_year_check;
alter table public.patients add constraint patients_birth_year_check check (birth_year is null or birth_year between 1900 and 2100);
alter table public.patients drop constraint if exists patients_country_check;
alter table public.patients add constraint patients_country_check check (country is null or country ~ '^[A-Z]{2}$');
alter table public.patients drop constraint if exists patients_goal_check;
alter table public.patients add constraint patients_goal_check check (goal is null or goal in ('rendimiento','bajar_grasa','ganar_musculo','energia_sueno','estres','lesion','salud_general'));
alter table public.patients drop constraint if exists patients_activity_level_check;
alter table public.patients add constraint patients_activity_level_check check (activity_level is null or activity_level in ('nada','1_2','3_4','5_mas'));

-- La persona fija su perfil completo. Los cinco datos son obligatorios. set_my_profile(text, boolean) queda por compatibilidad.
create or replace function public.set_my_profile_v2(p_sex text, p_tracks_cycle boolean, p_birth_year integer, p_country text, p_goal text, p_activity_level text) returns void
language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.current_patient_id();
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if p_sex is null or p_sex not in ('femenino','masculino','no_indica') then raise exception 'sexo invalido'; end if;
  if p_birth_year is null or p_birth_year < 1920 or p_birth_year > extract(year from now())::int then raise exception 'año invalido'; end if;
  if p_country is null or p_country !~ '^[A-Z]{2}$' then raise exception 'pais invalido'; end if;
  if p_goal is null or p_goal not in ('rendimiento','bajar_grasa','ganar_musculo','energia_sueno','estres','lesion','salud_general') then raise exception 'objetivo invalido'; end if;
  if p_activity_level is null or p_activity_level not in ('nada','1_2','3_4','5_mas') then raise exception 'actividad invalida'; end if;
  update public.patients set sex = p_sex, tracks_cycle = coalesce(p_tracks_cycle, false) or p_sex = 'femenino',
    birth_year = p_birth_year, country = p_country, goal = p_goal, activity_level = p_activity_level
    where id = v_patient;
end $$;
revoke all on function public.set_my_profile_v2(text, boolean, integer, text, text, text) from public, anon;
grant execute on function public.set_my_profile_v2(text, boolean, integer, text, text, text) to authenticated;
