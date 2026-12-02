-- Programas base de Tok (puerta 2): Sueño en 21 días, Fuerza y proteína 40+, Estrés y recuperación.
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261204_onboarding.sql y 20261206_hoja_vida_habitos.sql (set_log_settings).
-- 1) program_enrollments: programa de cada persona (activo, terminado o dejado), con historial. Solo la persona lee; nadie escribe directo.
-- 2) program_info(id): semanas, título, hábito del programa y hábito de inicio que reemplaza. Sincronizado con assets/programas.js (PROGRAMS)
--    y assets/plan.js (PILLARS[].short).
-- 3) start_program(p_program, p_ack): saca el hábito de inicio del mismo pilar, suma "Paso de la semana: …" y deja entrada en la hoja de vida.
--    Fuerza y proteína 40+ exige p_ack (la persona confirmó "Antes de partir").
-- 4) end_program(p_status, p_keep): terminado (solo pasadas todas las semanas) o dejado. Saca el hábito del programa; con p_keep vuelve
--    el hábito de inicio del pilar.
-- Los programas siguen en borrador hasta la firma de Manuel: la app no los muestra fuera de ?demo=1 (signed en programas.js).

create table if not exists public.program_enrollments (
  id bigserial primary key,
  patient_id uuid not null references public.patients(id) on delete cascade,
  program text not null check (program in ('sueno21','fuerza40','estres4')),
  version integer not null default 1,
  started_on date not null,
  status text not null default 'activo' check (status in ('activo','terminado','dejado')),
  ended_on date,
  habit text not null,
  replaced_habit text,
  safety_ack boolean not null default false,
  created_at timestamptz not null default now(),
  constraint program_enrollments_ended check ((status = 'activo') = (ended_on is null))
);
create unique index if not exists program_enrollments_one_active on public.program_enrollments (patient_id) where status = 'activo';
create index if not exists program_enrollments_patient on public.program_enrollments (patient_id, started_on desc);
alter table public.program_enrollments enable row level security;
drop policy if exists program_enrollments_own_select on public.program_enrollments;
create policy program_enrollments_own_select on public.program_enrollments for select to authenticated using (patient_id = public.current_patient_id());

create or replace function public.program_info(p_program text, out weeks integer, out title text, out habit text, out replaces text)
language sql immutable as $$
  select x.w, x.t, x.h, x.r from (values
    ('sueno21', 3, 'Sueño en 21 días', 'Paso de la semana: sueño', 'Misma hora al despertar y luz AM'),
    ('fuerza40', 4, 'Fuerza y proteína 40+', 'Paso de la semana: fuerza', 'Caminar 20 min y pausas activas'),
    ('estres4', 4, 'Estrés y recuperación', 'Paso de la semana: estrés', 'Pausa de 10 min (NSDR o respiración)')
  ) as x(id, w, t, h, r) where x.id = p_program $$;

create or replace function public.start_program(p_program text, p_ack boolean default false) returns text[]
language plpgsql security definer set search_path = public as $$
declare
  v_patient uuid := public.current_patient_id();
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_info record; v_mode text; v_freq text; v_old text[]; v_new text[]; v_replaced text;
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  select * into v_info from public.program_info(p_program);
  if v_info.weeks is null then raise exception 'programa invalido'; end if;
  if p_program = 'fuerza40' and not coalesce(p_ack, false) then raise exception 'falta confirmar antes de partir'; end if;
  if exists (select 1 from public.program_enrollments where patient_id = v_patient and status = 'activo') then raise exception 'ya tienes un programa activo'; end if;

  select mode, frequency, habits into v_mode, v_freq, v_old from public.log_settings where patient_id = v_patient;
  v_old := coalesce(v_old, '{}');
  select h into v_replaced from unnest(v_old) h where lower(h) = lower(v_info.replaces) limit 1;
  v_new := array(select h from unnest(v_old) with ordinality u(h, n)
    where lower(h) <> lower(v_info.replaces) and lower(h) <> lower(v_info.habit) order by n) || v_info.habit;
  if cardinality(v_new) > 8 then raise exception 'maximo 8 habitos'; end if;
  perform public.set_log_settings(v_patient, coalesce(v_mode, 'deportivo'), coalesce(v_freq, 'diaria'), v_new);

  insert into public.program_enrollments (patient_id, program, version, started_on, habit, replaced_habit, safety_ack)
    values (v_patient, p_program, 1, v_today, v_info.habit, v_replaced, coalesce(p_ack, false));
  insert into public.journal_entries (patient_id, entry_date, kind, title, body, author_kind, scope)
    values (v_patient, v_today, 'plan', 'Programa: ' || v_info.title,
      'Empieza hoy, ' || v_info.weeks || ' semanas. En el registro: ' || v_info.habit || '.'
      || case when v_replaced is not null then ' Reemplaza a: ' || v_replaced || '.' else '' end, 'paciente', 'bitacora');
  return v_new;
end $$;

create or replace function public.end_program(p_status text, p_keep boolean default false) returns text[]
language plpgsql security definer set search_path = public as $$
declare
  v_patient uuid := public.current_patient_id();
  v_today date := (now() at time zone 'America/Santiago')::date;
  v_row public.program_enrollments; v_info record; v_mode text; v_freq text; v_old text[]; v_new text[]; v_week integer;
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if p_status is null or p_status not in ('terminado','dejado') then raise exception 'estado invalido'; end if;
  select * into v_row from public.program_enrollments where patient_id = v_patient and status = 'activo' for update;
  if not found then raise exception 'sin programa activo'; end if;
  select * into v_info from public.program_info(v_row.program);
  if p_status = 'terminado' and v_today < v_row.started_on + v_info.weeks * 7 then raise exception 'el programa no ha terminado'; end if;
  v_week := least(v_info.weeks, (v_today - v_row.started_on) / 7 + 1);

  select mode, frequency, habits into v_mode, v_freq, v_old from public.log_settings where patient_id = v_patient;
  v_old := coalesce(v_old, '{}');
  v_new := array(select h from unnest(v_old) with ordinality u(h, n) where lower(h) <> lower(v_row.habit) order by n);
  if coalesce(p_keep, false) and cardinality(v_new) < 8 and not exists (select 1 from unnest(v_new) h where lower(h) = lower(v_info.replaces)) then
    v_new := v_new || v_info.replaces;
  end if;
  perform public.set_log_settings(v_patient, coalesce(v_mode, 'deportivo'), coalesce(v_freq, 'diaria'), v_new);

  update public.program_enrollments set status = p_status, ended_on = v_today where id = v_row.id;
  insert into public.journal_entries (patient_id, entry_date, kind, title, body, author_kind, scope)
    values (v_patient, v_today, 'plan', case when p_status = 'terminado' then 'Programa terminado: ' else 'Programa dejado: ' end || v_info.title,
      case when p_status = 'terminado' then 'Completó las ' || v_info.weeks || ' semanas.' else 'Lo dejó en la semana ' || v_week || ' de ' || v_info.weeks || '.' end
      || case when coalesce(p_keep, false) then ' Sigue con: ' || v_info.replaces || '.' else '' end, 'paciente', 'bitacora');
  return v_new;
end $$;

revoke all on function public.program_info(text), public.start_program(text, boolean), public.end_program(text, boolean) from public;
revoke all on function public.program_info(text), public.start_program(text, boolean), public.end_program(text, boolean) from anon;
grant execute on function public.start_program(text, boolean), public.end_program(text, boolean) to authenticated;
