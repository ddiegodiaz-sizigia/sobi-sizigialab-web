-- Onboarding de la puerta 2 ("Empiezo por mi cuenta"), paquete 2: guardar lo que la persona respondió en bienvenida.html.
-- Ejecutar en Supabase > SQL Editor. Idempotente. Requiere 20261130_registro_abierto.sql, 20261201_perfil.sql y 20261203_registro_unico.sql.
-- 1) athlete_logs.habits: los hábitos del plan se marcan en el registro diario (registro único), no solo en el general.
-- 2) onboarding_responses: respuestas y plan de inicio. Solo la persona lee; nadie escribe directo (save_onboarding).
-- 3) health_consent_events: consentimiento de datos de salud, con versión. Retirarlo borra los pilares (withdraw_health_consent).
-- 4) onboarding_funnel: contador anónimo de pantallas vistas por día (sin persona, sin respuestas). Solo lo lee el admin de plataforma.
-- Listas sincronizadas con assets/onboarding.js (STEPS, MINUTES, STYLES, HAS) y assets/plan.js (GOALS, PILLARS).

alter table public.athlete_logs add column if not exists habits jsonb;
alter table public.athlete_logs drop constraint if exists athlete_logs_habits_check;
alter table public.athlete_logs add constraint athlete_logs_habits_check check (habits is null or jsonb_typeof(habits) = 'object');

create table if not exists public.onboarding_responses (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  version integer not null,
  goals text[] not null default '{}',
  minutes integer,
  has text[] not null default '{}',
  pillars jsonb,
  plan jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.onboarding_responses enable row level security;
drop policy if exists onboarding_responses_own_select on public.onboarding_responses;
create policy onboarding_responses_own_select on public.onboarding_responses for select to authenticated using (patient_id = public.current_patient_id());

create table if not exists public.health_consent_events (
  id bigserial primary key,
  patient_id uuid not null references public.patients(id) on delete cascade,
  version text not null,
  action text not null check (action in ('accept','withdraw')),
  source text not null default 'onboarding',
  created_at timestamptz not null default now()
);
create index if not exists health_consent_events_patient on public.health_consent_events (patient_id, created_at desc);
alter table public.health_consent_events enable row level security;
drop policy if exists health_consent_events_own_select on public.health_consent_events;
create policy health_consent_events_own_select on public.health_consent_events for select to authenticated using (patient_id = public.current_patient_id());

create table if not exists public.onboarding_funnel (
  day date not null,
  step text not null,
  n integer not null default 0,
  primary key (day, step)
);
alter table public.onboarding_funnel enable row level security;
drop policy if exists onboarding_funnel_platform_select on public.onboarding_funnel;
create policy onboarding_funnel_platform_select on public.onboarding_funnel for select to authenticated using (public.is_platform_admin());

create or replace function public.health_consent_active(p_patient uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select e.action = 'accept' from public.health_consent_events e where e.patient_id = p_patient order by e.created_at desc, e.id desc limit 1), false) $$;

create or replace function public.onboarding_step(p_step text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_step is null or p_step not in ('inicio','objetivos','tiempo','estilo','tiene','datos','menor','consentimiento',
      'p:sueno','p:movimiento','p:nutricion','p:estres','p:relaciones','p:sustancias','rueda','armando','plan','cuenta','codigo','listo') then
    raise exception 'paso invalido';
  end if;
  insert into public.onboarding_funnel (day, step, n) values ((now() at time zone 'America/Santiago')::date, p_step, 1)
    on conflict (day, step) do update set n = public.onboarding_funnel.n + 1;
end $$;

create or replace function public.save_onboarding(p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_patient uuid := public.current_patient_id();
  v_goals text[]; v_has text[]; v_minutes integer; v_style text; v_year integer; v_country text; v_sex text;
  v_consent jsonb := p_data -> 'consent'; v_pillars jsonb := p_data -> 'pillars'; v_plan jsonb := p_data -> 'plan';
  v_habits text[]; v_old_habits text[]; v_mode text; v_freq text; v_old_style text; v_goal text; k text;
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or (p_data ->> 'version') is distinct from '1' then raise exception 'version invalida'; end if;

  if jsonb_typeof(p_data -> 'goals') <> 'array' then raise exception 'objetivos invalidos'; end if;
  v_goals := array(select jsonb_array_elements_text(p_data -> 'goals'));
  if cardinality(v_goals) < 1 or cardinality(v_goals) > 3
    or exists (select 1 from unnest(v_goals) g where g not in ('dormir','energia','grasa','fuerza','estres','deporte','envejecer','examen'))
    or (select count(distinct g) from unnest(v_goals) g) <> cardinality(v_goals) then raise exception 'objetivos invalidos'; end if;

  v_minutes := (p_data ->> 'minutes')::integer;
  if v_minutes is null or v_minutes not in (10, 20, 30, 45) then raise exception 'tiempo invalido'; end if;
  v_style := p_data ->> 'training_style';
  if v_style is null or v_style not in ('competitivo','salud','poco') then raise exception 'entrenamiento invalido'; end if;
  v_has := case when jsonb_typeof(p_data -> 'has') = 'array' then array(select jsonb_array_elements_text(p_data -> 'has')) else '{}'::text[] end;
  if exists (select 1 from unnest(v_has) h where h not in ('gimnasio','wearable','examenes','profesional')) then raise exception 'respuesta invalida'; end if;

  v_year := (p_data ->> 'birth_year')::integer;
  if v_year is null or v_year < 1920 or v_year > extract(year from now())::int then raise exception 'año invalido'; end if;
  if extract(year from now())::int - v_year < 18 then raise exception 'menor de edad'; end if;
  v_country := p_data ->> 'country';
  if v_country is null or v_country !~ '^[A-Z]{2}$' then raise exception 'pais invalido'; end if;
  v_sex := case when p_data ->> 'sex' is null then null when p_data ->> 'sex' = 'F' then 'femenino' when p_data ->> 'sex' = 'M' then 'masculino' else 'x' end;
  if v_sex = 'x' then raise exception 'sexo invalido'; end if;

  if v_consent is not null and jsonb_typeof(v_consent) = 'null' then v_consent := null; end if;
  if v_pillars is not null and jsonb_typeof(v_pillars) = 'null' then v_pillars := null; end if;
  if v_consent is not null and (jsonb_typeof(v_consent) <> 'object' or length(coalesce(v_consent ->> 'version', '')) not between 1 and 40) then raise exception 'consentimiento invalido'; end if;
  if v_pillars is not null then
    if v_consent is null then raise exception 'pilares sin consentimiento'; end if;
    if jsonb_typeof(v_pillars) <> 'object' then raise exception 'pilares invalidos'; end if;
    for k in select jsonb_object_keys(v_pillars) loop
      if k not in ('sueno','movimiento','nutricion','estres','relaciones','sustancias')
        or jsonb_typeof(v_pillars -> k) <> 'number' or (v_pillars ->> k) !~ '^[1-5]$' then raise exception 'pilares invalidos'; end if;
    end loop;
  end if;

  if v_plan is null or jsonb_typeof(v_plan) <> 'object' or jsonb_typeof(v_plan -> 'focus') <> 'array' then raise exception 'plan invalido'; end if;
  v_habits := array(select btrim(f ->> 'short') from jsonb_array_elements(v_plan -> 'focus') f);
  if cardinality(v_habits) < 1 or cardinality(v_habits) > 2 or exists (select 1 from unnest(v_habits) h where h is null or length(h) not between 2 and 40) then raise exception 'plan invalido'; end if;
  if v_consent is null then
    v_plan := jsonb_set(v_plan, '{focus}', (select jsonb_agg(f - 'score') from jsonb_array_elements(v_plan -> 'focus') f));
  end if;

  if v_consent is not null and not public.health_consent_active(v_patient) then
    insert into public.health_consent_events (patient_id, version, action) values (v_patient, v_consent ->> 'version', 'accept');
  end if;

  insert into public.onboarding_responses (patient_id, version, goals, minutes, has, pillars, plan)
    values (v_patient, 1, v_goals, v_minutes, v_has, v_pillars, v_plan)
    on conflict (patient_id) do update set version = excluded.version, goals = excluded.goals, minutes = excluded.minutes, has = excluded.has,
      pillars = excluded.pillars, plan = excluded.plan, updated_at = now();

  v_goal := case v_goals[1] when 'dormir' then 'energia_sueno' when 'energia' then 'energia_sueno' when 'grasa' then 'bajar_grasa'
    when 'fuerza' then 'ganar_musculo' when 'estres' then 'estres' when 'deporte' then 'rendimiento' else 'salud_general' end;
  select training_style into v_old_style from public.patients where id = v_patient;
  update public.patients set sex = coalesce(v_sex, sex, 'no_indica'), tracks_cycle = coalesce(tracks_cycle, false) or coalesce(v_sex, sex) = 'femenino',
    birth_year = v_year, country = v_country, goal = v_goal, training_style = v_style
    where id = v_patient;
  if v_old_style is distinct from v_style then
    insert into public.journal_entries (patient_id, entry_date, kind, title, body, author_kind, scope)
      values (v_patient, current_date, 'plan', 'Cómo entrena: ' || public.training_style_label(v_style), public.training_style_body(v_style), 'paciente', 'bitacora');
  end if;

  select mode, frequency, habits into v_mode, v_freq, v_old_habits from public.log_settings where patient_id = v_patient;
  v_old_habits := coalesce(v_old_habits, '{}');
  v_habits := v_old_habits || array(select h from unnest(v_habits) with ordinality u(h, n)
    where not exists (select 1 from unnest(v_old_habits) o where lower(o) = lower(h)) order by n);
  perform public.set_log_settings(v_patient, coalesce(v_mode, 'deportivo'), coalesce(v_freq, 'diaria'), v_habits[1:8]);

  insert into public.journal_entries (patient_id, entry_date, kind, title, body, author_kind, scope)
    values (v_patient, current_date, 'plan', 'Plan de inicio: ' || coalesce((v_plan ->> 'weeks'), '4') || ' semanas',
      'Hábitos: ' || array_to_string(array(select btrim(f ->> 'short') from jsonb_array_elements(v_plan -> 'focus') f), ', ') || '.', 'paciente', 'bitacora');
end $$;

create or replace function public.withdraw_health_consent() returns void
language plpgsql security definer set search_path = public as $$
declare v_patient uuid := public.current_patient_id(); v_version text;
begin
  if v_patient is null then raise exception 'no es paciente'; end if;
  if not public.health_consent_active(v_patient) then return; end if;
  select version into v_version from public.health_consent_events where patient_id = v_patient order by created_at desc, id desc limit 1;
  insert into public.health_consent_events (patient_id, version, action) values (v_patient, v_version, 'withdraw');
  update public.onboarding_responses set pillars = null,
    plan = jsonb_set(plan, '{focus}', coalesce((select jsonb_agg(f - 'score') from jsonb_array_elements(plan -> 'focus') f), '[]'::jsonb)), updated_at = now()
    where patient_id = v_patient;
end $$;

revoke all on function public.health_consent_active(uuid), public.save_onboarding(jsonb), public.withdraw_health_consent(), public.onboarding_step(text) from public;
revoke all on function public.health_consent_active(uuid), public.save_onboarding(jsonb), public.withdraw_health_consent() from anon;
grant execute on function public.save_onboarding(jsonb), public.withdraw_health_consent() to authenticated;
grant execute on function public.onboarding_step(text) to anon, authenticated;
