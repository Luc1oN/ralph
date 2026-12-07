-- RALPH routine alerts: meal times, missed-meal nudges, weekly weigh-in, and early reminder alerts.
--
-- Builds on 20261207000100_ralph_push.sql. The same every-minute job and Edge Function send these;
-- only what counts as "due" grows:
-- - Meal times: at each meal time, unless he's already been fed. Optionally a nudge 30 minutes
--   later if no meal has been logged since.
-- - Weigh-in: on the chosen weekday at the chosen time, unless he's been weighed in the past week.
-- - Reminders can alert ahead of their time (1 hour or 1 day before a vet visit, say).
-- All of these are off until someone turns them on, and go to every phone in the household that has
-- notifications on.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------

alter table public.pets
  add column meal_times time[] not null default '{}' check (cardinality(meal_times) <= 8),
  add column meal_alerts boolean not null default false,
  add column meal_missed_alerts boolean not null default false,
  -- ISO weekday: 1 = Monday … 7 = Sunday.
  add column weigh_in_day smallint check (weigh_in_day between 1 and 7),
  add column weigh_in_time time not null default '10:00',
  add column weigh_in_alerts boolean not null default false;

alter table public.reminders
  add column alert_before_minutes smallint not null default 0
    check (alert_before_minutes in (0, 15, 30, 60, 120, 1440));

-- One row per routine alert sent, so nothing is sent twice.
create table ralph_private.push_routine_sent (
  pet_id uuid not null references public.pets (id) on delete cascade,
  kind text not null check (kind in ('meal', 'meal_missed', 'weigh_in')),
  occurrence_at timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (pet_id, kind, occurrence_at)
);
alter table ralph_private.push_routine_sent enable row level security;
revoke all on ralph_private.push_routine_sent from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- What's due
-- ---------------------------------------------------------------------------

-- Meal names by position, like mealSlotName() in lib/routine.ts.
create or replace function ralph_private.meal_name(p_index integer, p_count integer)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_count = 1 then 'Meal'
    when p_index = 1 then 'Breakfast'
    when p_index = p_count then 'Dinner'
    when p_index = 2 then 'Lunch'
    else 'Afternoon meal'
  end
$$;

-- Reminders now alert alert_before_minutes ahead of each time they're due.
create or replace function ralph_private.push_due(p_now timestamptz default now())
returns table (reminder_id uuid, occurrence_at timestamptz)
language sql stable set search_path = '' as $$
  select r.id, o.at
  from public.reminders r
  join public.households h on h.id = r.household_id
  cross join lateral (select make_interval(mins => r.alert_before_minutes) as lead) l
  cross join lateral (
    select ralph_private.reminder_occurrence(r.due_at, r.repeat, h.timezone, p_now + l.lead) as at
  ) o
  where r.completed_at is null
    and r.due_at - l.lead <= p_now
    and o.at is not null
    and o.at - l.lead > p_now - interval '60 minutes'
    and o.at - l.lead >= r.updated_at - interval '1 minute'
    and exists (
      select 1
      from ralph_private.push_subscriptions s
      join public.member_devices d on d.id = s.device_id and d.revoked_at is null
      where s.household_id = r.household_id
    )
    and not exists (
      select 1 from ralph_private.push_sent ps where ps.reminder_id = r.id and ps.occurrence_at = o.at
    )
$$;

-- Meal and weigh-in alerts due now (sent at most 30 minutes late), with their message.
-- A meal counts as done if any meal was logged since halfway back to the previous meal time
-- (at most 3 hours before), so feeding a little early or late still counts.
create or replace function ralph_private.routine_due(p_now timestamptz default now())
returns table (
  pet_id uuid, household_id uuid, kind text, occurrence_at timestamptz,
  title text, body text, url text, tag text
)
language sql stable set search_path = '' as $$
  with pets as (
    select p.*, h.timezone as tz, (p_now at time zone h.timezone)::date as today
    from public.pets p
    join public.households h on h.id = p.household_id
    where (p.meal_alerts or p.meal_missed_alerts or p.weigh_in_alerts)
      and exists (
        select 1
        from ralph_private.push_subscriptions s
        join public.member_devices d on d.id = s.device_id and d.revoked_at is null
        where s.household_id = p.household_id
      )
  ),
  slots as (
    -- Each meal time today and yesterday (for just after midnight).
    select p.id as pet_id, p.household_id, p.name, p.sex, p.tz, p.updated_at, p.meal_alerts, p.meal_missed_alerts,
      p.food_per_meal_g, p.food_brand, m.ord::integer as ord, cardinality(p.meal_times) as n,
      (d.day + m.t) at time zone p.tz as at
    from pets p
    cross join lateral unnest(array(select x from unnest(p.meal_times) x order by x)) with ordinality as m(t, ord)
    cross join lateral (values (p.today), (p.today - 1)) d(day)
    where p.meal_alerts or p.meal_missed_alerts
  ),
  windows as (
    select s.*,
      s.at - least(
        interval '3 hours',
        (s.at - coalesce(lag(s.at) over (partition by s.pet_id order by s.at), s.at - interval '6 hours')) / 2
      ) as fed_since
    from slots s
  ),
  meal_alerts as (
    select w.*, k.kind, w.at + k.delay as alert_at, ralph_private.meal_name(w.ord, w.n) as meal
    from windows w
    cross join lateral (values ('meal', interval '0'), ('meal_missed', interval '30 minutes')) k(kind, delay)
    where (k.kind = 'meal' and w.meal_alerts) or (k.kind = 'meal_missed' and w.meal_missed_alerts)
  )
  select a.pet_id, a.household_id, a.kind, a.at,
    case a.kind
      when 'meal' then a.meal || ' time for ' || a.name
      else a.meal || ' not logged yet'
    end,
    case a.kind
      when 'meal' then 'Due ' || to_char(a.at at time zone a.tz, 'HH24:MI')
        || coalesce(' · ' || a.food_per_meal_g || ' g', '')
        || coalesce(case when a.food_per_meal_g is null then ' · ' else ' ' end || nullif(btrim(a.food_brand), ''), '')
        || '. Tap to log it.'
      else a.name || '''s ' || lower(a.meal) || ' was due at ' || to_char(a.at at time zone a.tz, 'HH24:MI')
        || '. Log it once ' || case when a.sex = 'female' then 'she' else 'he' end || '''s eaten.'
    end,
    '?log=meal',
    'meal-' || a.pet_id::text || '-' || to_char(a.at at time zone a.tz, 'YYYYMMDDHH24MI')
  from meal_alerts a
  where a.alert_at <= p_now
    and a.alert_at > p_now - interval '30 minutes'
    and a.alert_at >= a.updated_at - interval '1 minute'
    and not exists (
      select 1 from public.activities x
      where x.pet_id = a.pet_id and x.category = 'meal' and x.occurred_at >= a.fed_since and x.occurred_at <= p_now
    )
    and not exists (
      select 1 from ralph_private.push_routine_sent rs
      where rs.pet_id = a.pet_id and rs.kind = a.kind and rs.occurrence_at = a.at
    )

  union all

  select p.id, p.household_id, 'weigh_in', w.at,
    'Weigh-in day for ' || p.name,
    coalesce(
      'Last weighed ' || trim_scale(lw.weight_kg)::text || ' kg on ' || to_char(lw.measured_on, 'FMDD Mon') || '. ',
      ''
    ) || 'Tap to log today''s weight.',
    '?log=weight',
    'weigh-in-' || p.id::text
  from pets p
  cross join lateral (select (p.today + p.weigh_in_time) at time zone p.tz as at) w
  left join lateral (
    select r.weight_kg, r.measured_on from public.weight_records r
    where r.pet_id = p.id order by r.measured_on desc, r.created_at desc limit 1
  ) lw on true
  where p.weigh_in_alerts
    and p.weigh_in_day = extract(isodow from p.today)
    and w.at <= p_now
    and w.at > p_now - interval '30 minutes'
    and w.at >= p.updated_at - interval '1 minute'
    and not exists (select 1 from public.weight_records r where r.pet_id = p.id and r.measured_on > p.today - 7)
    and not exists (
      select 1 from ralph_private.push_routine_sent rs
      where rs.pet_id = p.id and rs.kind = 'weigh_in' and rs.occurrence_at = w.at
    )
$$;

-- Run every minute by pg_cron. Calls the Edge Function only when there's something to send.
create or replace function ralph_private.push_tick()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_config ralph_private.push_config;
begin
  if not exists (select 1 from ralph_private.push_due()) and not exists (select 1 from ralph_private.routine_due()) then
    return;
  end if;
  select * into v_config from ralph_private.push_config;
  perform net.http_post(
    url := v_config.function_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ralph-cron', v_config.cron_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;

-- Marks everything due as sent and returns one message per subscribed device.
create or replace function public.ralph_push_claim_due()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_reminders jsonb;
  v_routine jsonb;
begin
  with claimed as (
    insert into ralph_private.push_sent (reminder_id, occurrence_at)
    select d.reminder_id, d.occurrence_at from ralph_private.push_due() d
    on conflict do nothing
    returning reminder_id, occurrence_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'subscription_id', s.id,
      'endpoint', s.endpoint,
      'p256dh', s.p256dh,
      'auth', s.auth,
      'payload', jsonb_build_object(
        'title', r.title,
        'body', case (c.occurrence_at at time zone h.timezone)::date - (now() at time zone h.timezone)::date
            when 0 then 'Due ' || to_char(c.occurrence_at at time zone h.timezone, 'HH24:MI')
            when 1 then 'Due tomorrow at ' || to_char(c.occurrence_at at time zone h.timezone, 'HH24:MI')
            else 'Due ' || to_char(c.occurrence_at at time zone h.timezone, 'FMDy FMDD Mon "at" HH24:MI')
          end
          || coalesce(' · ' || left(nullif(btrim(r.notes), ''), 140), ''),
        'url', 'calendar/',
        'tag', 'reminder-' || r.id::text
      )
    )), '[]'::jsonb)
  into v_reminders
  from claimed c
  join public.reminders r on r.id = c.reminder_id
  join public.households h on h.id = r.household_id
  join ralph_private.push_subscriptions s on s.household_id = r.household_id
  join public.member_devices d on d.id = s.device_id and d.revoked_at is null;

  with due as materialized (
    select * from ralph_private.routine_due()
  ),
  claimed as (
    insert into ralph_private.push_routine_sent (pet_id, kind, occurrence_at)
    select pet_id, kind, occurrence_at from due
    on conflict do nothing
    returning pet_id, kind, occurrence_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'subscription_id', s.id,
      'endpoint', s.endpoint,
      'p256dh', s.p256dh,
      'auth', s.auth,
      'payload', jsonb_build_object('title', u.title, 'body', u.body, 'url', u.url, 'tag', u.tag)
    )), '[]'::jsonb)
  into v_routine
  from claimed c
  join due u on u.pet_id = c.pet_id and u.kind = c.kind and u.occurrence_at = c.occurrence_at
  join ralph_private.push_subscriptions s on s.household_id = u.household_id
  join public.member_devices d on d.id = s.device_id and d.revoked_at is null;

  return v_reminders || v_routine;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function ralph_private.meal_name(integer, integer) from public, anon, authenticated;
revoke all on function ralph_private.push_due(timestamptz) from public, anon, authenticated;
revoke all on function ralph_private.routine_due(timestamptz) from public, anon, authenticated;
revoke all on function ralph_private.push_tick() from public, anon, authenticated;
revoke all on function public.ralph_push_claim_due() from public, anon, authenticated;
grant execute on function public.ralph_push_claim_due() to service_role;
