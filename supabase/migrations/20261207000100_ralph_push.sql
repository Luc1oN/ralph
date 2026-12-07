-- RALPH phone notifications for reminders (Web Push).
--
-- How it fits together:
-- - A device that turns notifications on saves its push subscription with ralph_push_subscribe().
-- - Every minute pg_cron runs ralph_private.push_tick(). It only calls the ralph-push Edge Function
--   when a reminder has just come due and someone in that household has notifications on.
-- - The function claims the due reminders (ralph_push_claim_due, so each one is sent once), sends
--   an encrypted push to every subscribed device in the household, and reports back
--   (ralph_push_report), which drops subscriptions the push service says are gone.
-- - Repeating reminders notify at each repeat until they're ticked off. A reminder only notifies
--   for a time after it was last saved, so back-dating one or ticking it late never sends a stale alert.
--
-- Subscriptions, keys and the send log live in ralph_private, which the API doesn't expose. Devices
-- reach them only through the security definer functions below; the Edge Function uses the
-- service role.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table ralph_private.push_config (
  id boolean primary key default true check (id),
  -- VAPID keys. The Edge Function generates them on its first run, so the private key never leaves
  -- the server.
  vapid_public text,
  vapid_private jsonb,
  -- Shared secret the cron job sends to the Edge Function.
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  function_url text not null
);
insert into ralph_private.push_config (function_url)
values ('https://tfnlygofikamyoscdrik.supabase.co/functions/v1/ralph-push');

create table ralph_private.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null references public.household_members (id) on delete cascade,
  device_id uuid not null references public.member_devices (id) on delete cascade,
  -- Only the browsers' own push services, so the server never posts anywhere else.
  endpoint text not null unique check (
    char_length(endpoint) <= 1024 and endpoint ~ (
      '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|android\.googleapis\.com|'
      || 'push\.services\.mozilla\.com|notify\.windows\.com)/'
    )
  ),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_+/-]{86,88}=*$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_+/-]{22,24}=*$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_sent_at timestamptz,
  last_status integer,
  failures integer not null default 0
);
create index push_subscriptions_household_idx on ralph_private.push_subscriptions (household_id);
create index push_subscriptions_device_idx on ralph_private.push_subscriptions (device_id);

-- One row per reminder time that has been sent, so nothing is sent twice.
create table ralph_private.push_sent (
  reminder_id uuid not null references public.reminders (id) on delete cascade,
  occurrence_at timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (reminder_id, occurrence_at)
);

alter table ralph_private.push_config enable row level security;
alter table ralph_private.push_subscriptions enable row level security;
alter table ralph_private.push_sent enable row level security;
revoke all on ralph_private.push_config, ralph_private.push_subscriptions, ralph_private.push_sent
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- When reminders come due
-- ---------------------------------------------------------------------------

-- The latest time a reminder is due at or before p_now, or null if it isn't due yet.
-- Repeats keep the same wall-clock time in the household's time zone, like lib/reminders.ts:
-- 09:00 stays 09:00 across the clock change, and the 31st falls back to the end of shorter months.
create or replace function ralph_private.reminder_occurrence(
  p_due timestamptz, p_repeat text, p_tz text, p_now timestamptz
)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_due timestamp := p_due at time zone p_tz;
  v_now timestamp := p_now at time zone p_tz;
  v_n integer;
  v_at timestamp;
  v_result timestamptz;
begin
  if p_due > p_now then
    return null;
  end if;
  if p_repeat = 'daily' then
    v_n := floor(extract(epoch from (v_now - v_due)) / 86400);
    v_at := v_due + make_interval(days => v_n);
  elsif p_repeat = 'weekly' then
    v_n := floor(extract(epoch from (v_now - v_due)) / (7 * 86400));
    v_at := v_due + make_interval(days => 7 * v_n);
  elsif p_repeat = 'monthly' then
    v_n := (extract(year from v_now)::integer - extract(year from v_due)::integer) * 12
      + (extract(month from v_now)::integer - extract(month from v_due)::integer);
    v_at := v_due + make_interval(months => v_n);
    if v_at > v_now then
      v_at := v_due + make_interval(months => v_n - 1);
    end if;
  else
    return p_due;
  end if;
  v_result := v_at at time zone p_tz;
  -- In the hour the clocks go back, local time repeats; wait for the real time.
  return case when v_result <= p_now then v_result end;
end;
$$;

-- Reminders that came due in the last hour, haven't been sent, and have someone to send to.
create or replace function ralph_private.push_due(p_now timestamptz default now())
returns table (reminder_id uuid, occurrence_at timestamptz)
language sql stable set search_path = '' as $$
  select r.id, o.at
  from public.reminders r
  join public.households h on h.id = r.household_id
  cross join lateral (
    select ralph_private.reminder_occurrence(r.due_at, r.repeat, h.timezone, p_now) as at
  ) o
  where r.completed_at is null
    and r.due_at <= p_now
    and o.at is not null
    and o.at > p_now - interval '60 minutes'
    and o.at >= r.updated_at - interval '1 minute'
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

-- Run every minute by pg_cron. Calls the Edge Function only when there's something to send.
create or replace function ralph_private.push_tick()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_config ralph_private.push_config;
begin
  if not exists (select 1 from ralph_private.push_due()) then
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

-- ---------------------------------------------------------------------------
-- For devices (signed in)
-- ---------------------------------------------------------------------------

-- Save (or refresh) this device's subscription. A device keeps one: an older one is replaced.
create or replace function public.ralph_push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_device public.member_devices;
begin
  v_device := ralph_private.current_device();
  if v_device.id is null then
    raise exception 'This device is not signed in to a household' using errcode = '42501';
  end if;
  delete from ralph_private.push_subscriptions where device_id = v_device.id and endpoint <> p_endpoint;
  insert into ralph_private.push_subscriptions (household_id, member_id, device_id, endpoint, p256dh, auth)
  values (v_device.household_id, v_device.member_id, v_device.id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set
    household_id = excluded.household_id,
    member_id = excluded.member_id,
    device_id = excluded.device_id,
    p256dh = excluded.p256dh,
    auth = excluded.auth,
    updated_at = now(),
    last_status = null,
    failures = 0;
end;
$$;

create or replace function public.ralph_push_unsubscribe(p_endpoint text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_device public.member_devices;
begin
  v_device := ralph_private.current_device();
  delete from ralph_private.push_subscriptions where device_id = v_device.id and endpoint = p_endpoint;
end;
$$;

-- Whether this endpoint is saved, and how many devices in the household get reminders.
create or replace function public.ralph_push_status(p_endpoint text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_device public.member_devices;
begin
  v_device := ralph_private.current_device();
  if v_device.id is null then
    return jsonb_build_object('saved', false, 'devices', 0);
  end if;
  return jsonb_build_object(
    'saved', exists (
      select 1 from ralph_private.push_subscriptions
      where device_id = v_device.id and endpoint = p_endpoint
    ),
    'devices', (
      select count(distinct s.device_id)
      from ralph_private.push_subscriptions s
      join public.member_devices d on d.id = s.device_id and d.revoked_at is null
      where s.household_id = v_device.household_id
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- For the Edge Function (service role only)
-- ---------------------------------------------------------------------------

create or replace function public.ralph_push_check_secret(p_secret text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_secret = cron_secret, false) from ralph_private.push_config
$$;

create or replace function public.ralph_push_keys()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('public_key', vapid_public, 'private_jwk', vapid_private) from ralph_private.push_config
$$;

-- First writer wins, so two runs at once can't end up with different keys.
create or replace function public.ralph_push_set_keys(p_public text, p_private jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  update ralph_private.push_config set vapid_public = p_public, vapid_private = p_private
  where vapid_public is null;
  return public.ralph_push_keys();
end;
$$;

-- Marks due reminders as sent and returns one message per subscribed device.
create or replace function public.ralph_push_claim_due()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_result jsonb;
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
        'body', 'Due ' || to_char(c.occurrence_at at time zone h.timezone, 'HH24:MI')
          || coalesce(' · ' || left(nullif(btrim(r.notes), ''), 140), ''),
        'url', 'calendar/',
        'tag', 'reminder-' || r.id::text
      )
    )), '[]'::jsonb)
  into v_result
  from claimed c
  join public.reminders r on r.id = c.reminder_id
  join public.households h on h.id = r.household_id
  join ralph_private.push_subscriptions s on s.household_id = r.household_id
  join public.member_devices d on d.id = s.device_id and d.revoked_at is null;
  return v_result;
end;
$$;

-- A test message for the devices signed in as one auth user (the "Send a test" button).
create or replace function public.ralph_push_test_jobs(p_auth_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'subscription_id', s.id,
      'endpoint', s.endpoint,
      'p256dh', s.p256dh,
      'auth', s.auth,
      'payload', jsonb_build_object(
        'title', 'Notifications are on',
        'body', 'Reminders for ' || coalesce(p.name, 'your puppy') || ' will show up like this.',
        'url', 'settings/',
        'tag', 'ralph-test'
      )
    )), '[]'::jsonb)
  from ralph_private.push_subscriptions s
  join public.member_devices d on d.id = s.device_id and d.revoked_at is null and d.auth_user_id = p_auth_user
  left join lateral (
    select name from public.pets where household_id = s.household_id order by created_at limit 1
  ) p on true
$$;

-- Records how each send went. Gone subscriptions (404/410) and ones failing 10 times are dropped.
create or replace function public.ralph_push_report(p_results jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  update ralph_private.push_subscriptions s set
    last_status = (x ->> 'status')::integer,
    last_sent_at = case when (x ->> 'status')::integer between 200 and 299 then now() else s.last_sent_at end,
    failures = case when (x ->> 'status')::integer between 200 and 299 then 0 else s.failures + 1 end
  from jsonb_array_elements(p_results) x
  where s.id = (x ->> 'id')::uuid;
  delete from ralph_private.push_subscriptions where last_status in (404, 410) or failures >= 10;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function ralph_private.reminder_occurrence(timestamptz, text, text, timestamptz) from public, anon, authenticated;
revoke all on function ralph_private.push_due(timestamptz) from public, anon, authenticated;
revoke all on function ralph_private.push_tick() from public, anon, authenticated;
revoke all on function public.ralph_push_subscribe(text, text, text) from public, anon, authenticated;
revoke all on function public.ralph_push_unsubscribe(text) from public, anon, authenticated;
revoke all on function public.ralph_push_status(text) from public, anon, authenticated;
revoke all on function public.ralph_push_check_secret(text) from public, anon, authenticated;
revoke all on function public.ralph_push_keys() from public, anon, authenticated;
revoke all on function public.ralph_push_set_keys(text, jsonb) from public, anon, authenticated;
revoke all on function public.ralph_push_claim_due() from public, anon, authenticated;
revoke all on function public.ralph_push_test_jobs(uuid) from public, anon, authenticated;
revoke all on function public.ralph_push_report(jsonb) from public, anon, authenticated;

grant execute on function public.ralph_push_subscribe(text, text, text) to authenticated;
grant execute on function public.ralph_push_unsubscribe(text) to authenticated;
grant execute on function public.ralph_push_status(text) to authenticated;

grant execute on function public.ralph_push_check_secret(text) to service_role;
grant execute on function public.ralph_push_keys() to service_role;
grant execute on function public.ralph_push_set_keys(text, jsonb) to service_role;
grant execute on function public.ralph_push_claim_due() to service_role;
grant execute on function public.ralph_push_test_jobs(uuid) to service_role;
grant execute on function public.ralph_push_report(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Schedule
-- ---------------------------------------------------------------------------

select cron.schedule('ralph-push-reminders', '* * * * *', 'select ralph_private.push_tick()');
