-- RALPH toilet alerts: a phone alert when he's "due out".
--
-- Builds on 20261207000200_ralph_routine_alerts.sql. Home already shows "Due out" once he has gone
-- his usual time without a toilet trip (usualToiletGap / toiletHint in lib/stats.ts). With
-- pets.toilet_alerts on, every phone in the household that has notifications on also gets an alert
-- at that moment:
-- - his usual gap = the median gap between toilet trips over the past week, ignoring gaps under
--   10 minutes (one trip outside), over 4 hours (a trip nobody logged) or across an overnight sleep;
--   rounded to 5 minutes, at least 15. Needs 6 gaps before it's trusted, like the app.
-- - one alert per trip, at last trip + usual gap;
-- - none while he's asleep, and none if he was asleep when he became due (whoever logs the wake-up
--   is with him, so the Home card is enough then);
-- - sent at most 30 minutes late, and never for a time before the setting was turned on.

alter table public.pets add column toilet_alerts boolean not null default false;

alter table ralph_private.push_routine_sent drop constraint push_routine_sent_kind_check;
alter table ralph_private.push_routine_sent
  add constraint push_routine_sent_kind_check check (kind in ('meal', 'meal_missed', 'weigh_in', 'toilet'));

-- Minutes → "45m", "1h 20m", "2h", like fmtDuration() in lib/time.ts.
create or replace function ralph_private.fmt_minutes(p_minutes integer)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_minutes < 60 then p_minutes || 'm'
    when p_minutes % 60 = 0 then (p_minutes / 60) || 'h'
    else (p_minutes / 60) || 'h ' || (p_minutes % 60) || 'm'
  end
$$;

-- His last toilet trip, his usual gap, and when that makes him due out. No row until there's a
-- trip and enough gaps to go on. Same rules as usualToiletGap() and toiletHint() in lib/stats.ts.
create or replace function ralph_private.toilet_due_at(p_pet_id uuid, p_now timestamptz default now())
returns table (last_trip timestamptz, usual_minutes integer, alert_at timestamptz)
language sql stable set search_path = '' as $$
  with trips as (
    select a.occurred_at as t, lag(a.occurred_at) over (order by a.occurred_at) as prev
    from public.activities a
    where a.pet_id = p_pet_id and a.category = 'toilet'
      and a.occurred_at >= p_now - interval '7 days' and a.occurred_at <= p_now
  ),
  gaps as (
    select extract(epoch from (t.t - t.prev)) / 60 as minutes
    from trips t
    where t.prev is not null
      and t.t - t.prev between interval '10 minutes' and interval '4 hours'
      and not exists (
        select 1 from public.activities n
        where n.pet_id = p_pet_id and n.category = 'sleep' and n.details ->> 'kind' = 'overnight'
          and t.prev < coalesce(n.ended_at, p_now) and t.t > n.occurred_at
      )
  ),
  usual as (
    select greatest(15, round((percentile_cont(0.5) within group (order by g.minutes))::numeric / 5) * 5)::integer as minutes
    from gaps g
    having count(*) >= 6
  ),
  last as (
    select max(a.occurred_at) as t
    from public.activities a
    where a.pet_id = p_pet_id and a.category = 'toilet' and a.occurred_at <= p_now
  )
  select l.t, u.minutes, l.t + make_interval(mins => u.minutes)
  from usual u
  cross join last l
  where l.t is not null
$$;

-- The toilet alert for one pet that's due now, whether or not alerts are on (routine_due checks
-- that). Kept separate so it can be checked against real data without sending anything.
create or replace function ralph_private.toilet_alert(p_pet_id uuid, p_now timestamptz default now())
returns table (occurrence_at timestamptz, alert_at timestamptz, usual_minutes integer)
language sql stable set search_path = '' as $$
  select d.last_trip, d.alert_at, d.usual_minutes
  from ralph_private.toilet_due_at(p_pet_id, p_now) d
  where d.alert_at <= p_now
    and d.alert_at > p_now - interval '30 minutes'
    and not exists (
      select 1 from public.activities s
      where s.pet_id = p_pet_id and s.category = 'sleep'
        and (
          -- asleep now
          (s.occurred_at <= p_now and (s.ended_at is null or s.ended_at > p_now))
          -- or asleep when he became due
          or (s.occurred_at <= d.alert_at and (s.ended_at is null or s.ended_at > d.alert_at))
        )
    )
$$;

-- Meal, weigh-in and toilet alerts due now, with their message. Meal and weigh-in parts are as in
-- 20261207000200_ralph_routine_alerts.sql.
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
    where (p.meal_alerts or p.meal_missed_alerts or p.weigh_in_alerts or p.toilet_alerts)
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

  union all

  -- Toilet: one alert per trip, keyed by the time of his last trip.
  select p.id, p.household_id, 'toilet', t.occurrence_at,
    p.name || '''s due out',
    'Last out at ' || to_char(t.occurrence_at at time zone p.tz, 'HH24:MI') || '. '
      || case when p.sex = 'female' then 'She' else 'He' end || ' usually goes every '
      || ralph_private.fmt_minutes(t.usual_minutes) || '. Tap to log the trip.',
    '?log=toilet',
    'toilet-' || p.id::text
  from pets p
  cross join lateral ralph_private.toilet_alert(p.id, p_now) t
  where p.toilet_alerts
    and t.alert_at >= p.updated_at - interval '1 minute'
    and not exists (
      select 1 from ralph_private.push_routine_sent rs
      where rs.pet_id = p.id and rs.kind = 'toilet' and rs.occurrence_at = t.occurrence_at
    )
$$;

revoke all on function ralph_private.fmt_minutes(integer) from public, anon, authenticated;
revoke all on function ralph_private.toilet_due_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function ralph_private.toilet_alert(uuid, timestamptz) from public, anon, authenticated;
revoke all on function ralph_private.routine_due(timestamptz) from public, anon, authenticated;
