-- Hoja de vida: la entrada "Registro: deportivo diario" nombra los hábitos (02-12).
-- Antes el texto del deportivo los omitía, aunque el onboarding carga 2 hábitos al registro deportivo.
-- Única diferencia con 20261101_organizaciones.sql: una línea nueva con los hábitos del caso deportivo.
-- Mantener en sincronía con settingsSummary() de assets/registro-comun.js. Idempotente (create or replace).

create or replace function public.set_log_settings(p_patient uuid, p_mode text, p_frequency text, p_habits text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_patient uuid := coalesce(p_patient, public.current_patient_id());
  v_prof uuid := public.current_professional_id();
  v_by text; v_prof_name text; v_freq text; v_habits text[]; v_old public.log_settings;
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if v_patient = public.current_patient_id() then v_by := 'paciente';
  elsif public.is_patient_admin(v_patient) then v_by := 'admin';
  elsif v_prof is not null and exists (select 1 from public.care_links l where l.professional_id = v_prof and l.patient_id = v_patient
      and l.revoked_at is null and 'semaforo' = any (l.scopes)) then v_by := 'profesional';
  else raise exception 'sin permiso'; end if;
  if p_mode not in ('deportivo','comun') then raise exception 'tipo de registro invalido'; end if;
  if p_frequency not in ('diaria','semanal') then raise exception 'frecuencia invalida'; end if;
  v_freq := case when p_mode = 'deportivo' then 'diaria' else p_frequency end;
  v_habits := coalesce(array(select trim(h) from unnest(coalesce(p_habits, '{}')) with ordinality u(h, n) order by n), '{}');
  if cardinality(v_habits) > 8 then raise exception 'maximo 8 habitos'; end if;
  if exists (select 1 from unnest(v_habits) h where length(h) < 2 or length(h) > 40) then raise exception 'habito invalido'; end if;
  if (select count(distinct lower(h)) from unnest(v_habits) h) <> cardinality(v_habits) then raise exception 'habito repetido'; end if;
  select * into v_old from public.log_settings where patient_id = v_patient;
  if found and v_old.mode = p_mode and v_old.frequency = v_freq and v_old.habits = v_habits then return; end if;
  if v_by = 'profesional' then select name into v_prof_name from public.professionals where id = v_prof; end if;
  insert into public.log_settings (patient_id, mode, frequency, habits, set_by, set_by_professional, updated_at)
    values (v_patient, p_mode, v_freq, v_habits, v_by, case when v_by = 'profesional' then v_prof end, now())
    on conflict (patient_id) do update set mode = excluded.mode, frequency = excluded.frequency, habits = excluded.habits,
      set_by = excluded.set_by, set_by_professional = excluded.set_by_professional, updated_at = now();
  insert into public.journal_entries (patient_id, entry_date, kind, title, body, author_kind, author_professional_id, scope)
    values (v_patient, current_date, 'plan',
      'Registro: ' || case when p_mode = 'deportivo' then 'deportivo diario' when v_freq = 'semanal' then 'general semanal' else 'general diario' end,
      case when p_mode = 'deportivo' then 'Sueño, fatiga, ánimo, dolor y carga de cada sesión.'
             || case when cardinality(v_habits) > 0 then ' Hábitos: ' || array_to_string(v_habits, ', ') || '.' else '' end
           when cardinality(v_habits) = 0 then 'Energía, sueño y estrés. Sin hábitos definidos.'
           else 'Energía, sueño y estrés. Hábitos: ' || array_to_string(v_habits, ', ') || '.' end
      || case when v_prof_name is not null then ' Definido por ' || v_prof_name || '.' else '' end,
      v_by, case when v_by = 'profesional' then v_prof end, 'bitacora');
end $$;
