-- Ciclo menstrual para el profesional (pestaña Ciclo de la ficha en equipo.html, assets/ficha-profesional.js).
-- Idempotente. Se aplica a mano en Supabase > SQL Editor.
-- cycle_logs no tiene política para profesionales ni para admin (solo la persona, regla 4): esta función es la única
-- puerta. Exige vínculo activo con el permiso 'ciclo' y deja una fila en access_log (scope 'ciclo') en cada lectura.
-- Devuelve 1 año de registros (fecha, sangrado, flujo, síntomas) y si la persona tiene el registro activo. Sin notas.

create or replace function public.patient_ciclo(p_patient uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_prof uuid := public.current_professional_id();
begin
  if v_prof is null or not exists (select 1 from public.care_links l where l.professional_id = v_prof and l.patient_id = p_patient
      and l.revoked_at is null and 'ciclo' = any (l.scopes)) then
    raise exception 'sin permiso ciclo';
  end if;
  insert into public.access_log (professional_id, patient_id, scope) values (v_prof, p_patient, 'ciclo');
  return jsonb_build_object(
    'tracks_cycle', (select coalesce(p.tracks_cycle, false) or coalesce(p.sex = 'femenino', false) from public.patients p where p.id = p_patient),
    'logs', coalesce((select jsonb_agg(jsonb_build_object('log_date', c.log_date, 'bleeding', c.bleeding, 'flow', c.flow, 'symptoms', c.symptoms) order by c.log_date)
      from public.cycle_logs c where c.patient_id = p_patient and c.log_date >= current_date - 365), '[]'::jsonb));
end $$;

revoke all on function public.patient_ciclo(uuid) from public, anon;
grant execute on function public.patient_ciclo(uuid) to authenticated;
