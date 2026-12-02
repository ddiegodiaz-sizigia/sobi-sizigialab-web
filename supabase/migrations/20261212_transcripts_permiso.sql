-- Notas de consulta por función (02-12). Cierra el bloqueante 1 de docs/PRODUCTO.md: el admin leía transcripts por RLS
-- directo (transcripts_admin_all), sin dejar rastro en access_log. Ejecutar en Supabase > SQL Editor. Idempotente.
-- Requiere 20261101_organizaciones.sql y 20261207_admin_access_log.sql (admin_log_access).
-- Ahora:
--   * admin_transcripts(p_patient): las notas de una persona de su organización; registra el acceso (scope consultas).
--   * admin_delete_transcript(p_id): borrar una nota (un delete por RLS necesita poder leer la fila).
--   * El admin sigue creando notas por RLS (transcripts_admin_insert: solo insert, sin lectura).
--   * La persona sigue leyendo sus notas (transcripts_patient_read, sin cambios).

create or replace function public.admin_transcripts(p_patient uuid) returns setof public.transcripts
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_patient_admin(p_patient) then raise exception 'sin permiso'; end if;
  perform public.admin_log_access(array[p_patient], 'consultas');
  return query select * from public.transcripts t where t.patient_id = p_patient order by t.session_date desc, t.created_at desc;
end $$;

create or replace function public.admin_delete_transcript(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_patient uuid;
begin
  select t.patient_id into v_patient from public.transcripts t where t.id = p_id;
  if v_patient is null or not public.is_patient_admin(v_patient) then raise exception 'sin permiso'; end if;
  delete from public.transcripts where id = p_id;
  return true;
end $$;

drop policy if exists transcripts_admin_all on public.transcripts;
drop policy if exists transcripts_admin_insert on public.transcripts;
create policy transcripts_admin_insert on public.transcripts for insert with check (public.is_patient_admin(patient_id));

revoke all on function public.admin_transcripts(uuid), public.admin_delete_transcript(uuid) from public, anon;
grant execute on function public.admin_transcripts(uuid), public.admin_delete_transcript(uuid) to authenticated;
