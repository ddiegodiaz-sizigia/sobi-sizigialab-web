-- Chat con IA de Tok (paso c de la dirección de producto, 02-12). Educación y hábitos, nunca indicación médica.
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261204_onboarding.sql (onboarding_responses, health_consent_active)
-- y 20261210_programas_base.sql (program_enrollments, program_info).
-- 1) chat_messages: la conversación de cada persona. Solo la persona lee (ni admin ni profesional: puede traer salud mental, regla 4).
--    Nadie escribe directo: chat_send (mensaje de la persona) y chat_reply (respuesta de Tok), llamadas por /api/chat (worker/index.mjs).
-- 2) chat_usage: mensajes por persona y mes. Tope en chat_limit(). Las urgencias y crisis no cuentan (p_counts = false):
--    el aviso del 131 y del *4141 nunca queda bloqueado por el tope.
-- 3) chat_context(p_patient): lo que la IA sabe de la persona. Sin notas libres, lesiones, ciclo, exámenes ni equipo.
--    Datos de salud (pilares y registro) solo con el consentimiento activo.
-- 4) chat_quota(): usados y tope del mes, para la pantalla.

create table if not exists public.chat_messages (
  id bigserial primary key,
  patient_id uuid not null references public.patients(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 8000),
  flag text check (flag is null or flag in ('urgencia','crisis','rechazo')),
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_patient on public.chat_messages (patient_id, created_at desc, id desc);
alter table public.chat_messages enable row level security;
drop policy if exists chat_messages_own_select on public.chat_messages;
create policy chat_messages_own_select on public.chat_messages for select to authenticated using (patient_id = public.current_patient_id());

create table if not exists public.chat_usage (
  patient_id uuid not null references public.patients(id) on delete cascade,
  month date not null,
  n integer not null default 0 check (n >= 0),
  primary key (patient_id, month)
);
alter table public.chat_usage enable row level security;
drop policy if exists chat_usage_own_select on public.chat_usage;
create policy chat_usage_own_select on public.chat_usage for select to authenticated using (patient_id = public.current_patient_id());

-- Tope mensual por persona. Sincronizado con LIMIT en worker/chat-core.mjs (solo para el texto).
create or replace function public.chat_limit() returns integer language sql immutable as $$ select 60 $$;

create or replace function public.chat_quota() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('used', coalesce((select u.n from public.chat_usage u
      where u.patient_id = public.current_patient_id() and u.month = date_trunc('month', current_date)::date), 0),
    'limit', public.chat_limit()) $$;

create or replace function public.chat_context(p_patient uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_health boolean := public.health_consent_active(p_patient);
begin
  select jsonb_build_object(
    'first_name', nullif(split_part(trim(coalesce(p.name, '')), ' ', 1), ''),
    'age', case when p.birth_year is null then null else extract(year from current_date)::int - p.birth_year end,
    'sex', p.sex, 'goal', p.goal, 'activity_level', p.activity_level, 'training_style', p.training_style,
    'health_consent', v_health)
  into v from public.patients p where p.id = p_patient;
  if v is null then return null; end if;

  v := v || jsonb_build_object('goals', coalesce((select to_jsonb(o.goals) from public.onboarding_responses o where o.patient_id = p_patient), '[]'::jsonb),
    'plan', (select o.plan from public.onboarding_responses o where o.patient_id = p_patient));

  v := v || jsonb_build_object('program', (select jsonb_build_object('title', (public.program_info(e.program)).title,
      'weeks', (public.program_info(e.program)).weeks, 'week', least((current_date - e.started_on) / 7 + 1, (public.program_info(e.program)).weeks),
      'started_on', e.started_on)
    from public.program_enrollments e where e.patient_id = p_patient and e.status = 'activo'));

  if v_health then
    v := v || jsonb_build_object(
      'pillars', (select o.pillars from public.onboarding_responses o where o.patient_id = p_patient),
      'logs', coalesce((select jsonb_agg(s.x order by s.d) from (
          select a.log_date as d, jsonb_strip_nulls(jsonb_build_object('fecha', a.log_date, 'sueno_h', a.sleep_hours, 'calidad_sueno', a.sleep_quality,
            'fatiga', a.fatigue, 'animo', a.mood, 'estres', a.stress, 'entreno', a.trained, 'min_entreno', a.session_minutes, 'habitos', a.habits)) as x
          from public.athlete_logs a where a.patient_id = p_patient and a.log_date >= current_date - 14
          union all
          select w.log_date, jsonb_strip_nulls(jsonb_build_object('fecha', w.log_date, 'periodo', w.period, 'sueno_h', w.sleep_hours,
            'calidad_sueno', w.sleep_quality, 'energia', w.energy, 'estres', w.stress, 'habitos', w.habits))
          from public.wellness_logs w where w.patient_id = p_patient and w.log_date >= current_date - 14) s(d, x)), '[]'::jsonb));
  end if;
  return v;
end $$;
revoke all on function public.chat_context(uuid) from public, anon, authenticated;

-- Mensaje de la persona. Devuelve el contexto y las últimas 20 entradas para armar la llamada a la IA.
-- p_counts = false: urgencia o crisis detectada antes de llamar a la IA (no gasta el tope y no se bloquea por él).
create or replace function public.chat_send(p_text text, p_counts boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.current_patient_id(); v_text text := trim(coalesce(p_text, '')); v_n integer;
  v_month date := date_trunc('month', current_date)::date; v_by integer;
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if char_length(v_text) < 1 or char_length(v_text) > 2000 then raise exception 'mensaje invalido'; end if;
  select p.birth_year into v_by from public.patients p where p.id = v_patient;
  if v_by is not null and extract(year from current_date)::int - v_by < 18 then raise exception 'menor de edad'; end if;
  if coalesce(p_counts, true) then
    insert into public.chat_usage (patient_id, month, n) values (v_patient, v_month, 1)
      on conflict (patient_id, month) do update set n = chat_usage.n + 1 where chat_usage.n < public.chat_limit()
      returning n into v_n;
    if v_n is null then
      return jsonb_build_object('ok', false, 'reason', 'limite', 'used', public.chat_limit(), 'limit', public.chat_limit());
    end if;
  else
    select coalesce((select u.n from public.chat_usage u where u.patient_id = v_patient and u.month = v_month), 0) into v_n;
  end if;
  insert into public.chat_messages (patient_id, role, content) values (v_patient, 'user', v_text);
  return jsonb_build_object('ok', true, 'used', v_n, 'limit', public.chat_limit(), 'context', public.chat_context(v_patient),
    'history', coalesce((select jsonb_agg(jsonb_build_object('role', h.role, 'content', h.content) order by h.created_at, h.id)
      from (select m.role, m.content, m.created_at, m.id from public.chat_messages m where m.patient_id = v_patient
            order by m.created_at desc, m.id desc limit 20) h), '[]'::jsonb));
end $$;

-- Respuesta de Tok. Solo si el último mensaje es de la persona (una respuesta por mensaje).
create or replace function public.chat_reply(p_text text, p_flag text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.current_patient_id(); v_last text;
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if p_text is null or char_length(p_text) < 1 or char_length(p_text) > 8000 then raise exception 'respuesta invalida'; end if;
  if p_flag is not null and p_flag not in ('urgencia','crisis','rechazo') then raise exception 'marca invalida'; end if;
  select m.role into v_last from public.chat_messages m where m.patient_id = v_patient order by m.created_at desc, m.id desc limit 1;
  if v_last is distinct from 'user' then raise exception 'sin mensaje pendiente'; end if;
  insert into public.chat_messages (patient_id, role, content, flag) values (v_patient, 'assistant', p_text, p_flag);
end $$;

revoke all on function public.chat_quota() from public, anon;
revoke all on function public.chat_send(text, boolean) from public, anon;
revoke all on function public.chat_reply(text, text) from public, anon;
grant execute on function public.chat_quota() to authenticated;
grant execute on function public.chat_send(text, boolean) to authenticated;
grant execute on function public.chat_reply(text, text) to authenticated;
