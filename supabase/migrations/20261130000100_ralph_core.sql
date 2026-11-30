-- RALPH core schema
-- Shares the PracticePal Supabase project: all RALPH helpers live in `ralph_private`
-- (not exposed over the API) and storage uses the `ralph-media` bucket.

create schema if not exists ralph_private;
revoke all on schema ralph_private from public, anon;
grant usage on schema ralph_private to authenticated;

-- ---------------------------------------------------------------------------
-- App settings (single row)
-- ---------------------------------------------------------------------------
create table ralph_private.settings (
  id boolean primary key default true check (id),
  allow_new_households boolean not null default true
);
insert into ralph_private.settings (id) values (true) on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Households, members, devices, invitations
-- ---------------------------------------------------------------------------
create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  timezone text not null default 'Europe/Dublin',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table public.household_members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  unique (id, household_id)
);
create unique index household_members_name_uniq
  on public.household_members (household_id, lower(btrim(display_name)));

alter table public.households
  add constraint households_created_by_fkey foreign key (created_by)
    references public.household_members (id) on delete set null,
  add constraint households_updated_by_fkey foreign key (updated_by)
    references public.household_members (id) on delete set null;

-- One person can use several devices (Safari + installed app, phone + laptop).
create table public.member_devices (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  member_id uuid not null,
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  label text check (char_length(label) <= 60),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.household_members (id) on delete set null,
  foreign key (member_id, household_id)
    references public.household_members (id, household_id) on delete cascade,
  unique (auth_user_id, household_id)
);
create index member_devices_auth_idx on public.member_devices (auth_user_id) where revoked_at is null;
create index member_devices_member_idx on public.member_devices (member_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  kind text not null check (kind in ('member', 'device')),
  token_hash bytea not null unique,
  display_name text check (char_length(btrim(display_name)) between 1 and 40),
  member_id uuid,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references public.household_members (id) on delete cascade,
  redeemed_at timestamptz,
  redeemed_by_member uuid references public.household_members (id) on delete set null,
  redeemed_by_device uuid references public.member_devices (id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references public.household_members (id) on delete set null,
  foreign key (member_id, household_id)
    references public.household_members (id, household_id) on delete cascade,
  check ((kind = 'member' and member_id is null and display_name is not null)
      or (kind = 'device' and member_id is not null)),
  check (expires_at > created_at)
);
create index invitations_household_idx on public.invitations (household_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Pets
-- ---------------------------------------------------------------------------
create table public.pets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  breed text check (char_length(breed) <= 60),
  sex text check (sex in ('male', 'female')),
  date_of_birth date,
  date_joined date,
  photo_path text check (char_length(photo_path) <= 300),
  food_brand text check (char_length(food_brand) <= 80),
  food_per_meal_g smallint check (food_per_meal_g between 1 and 2000),
  meals_per_day smallint not null default 3 check (meals_per_day between 1 and 8),
  training_goal_per_day smallint not null default 3 check (training_goal_per_day between 0 and 20),
  notes text check (char_length(notes) <= 4000),
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  unique (id, household_id),
  check (date_joined is null or date_of_birth is null or date_joined >= date_of_birth)
);
create index pets_household_idx on public.pets (household_id);

-- ---------------------------------------------------------------------------
-- Activity details validation (meal / toilet / sleep / activity)
-- ---------------------------------------------------------------------------
create or replace function ralph_private.only_keys(d jsonb, allowed text[])
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(bool_and(k = any (allowed)), true) from jsonb_object_keys(d) as k
$$;

create or replace function ralph_private.opt_in(d jsonb, key text, allowed text[])
returns boolean language sql immutable set search_path = '' as $$
  select not (d ? key) or (jsonb_typeof(d -> key) = 'string' and (d ->> key) = any (allowed))
$$;

create or replace function ralph_private.opt_bool(d jsonb, key text)
returns boolean language sql immutable set search_path = '' as $$
  select not (d ? key) or jsonb_typeof(d -> key) = 'boolean'
$$;

create or replace function ralph_private.opt_num(d jsonb, key text, lo numeric, hi numeric)
returns boolean language sql immutable set search_path = '' as $$
  select not (d ? key) or (jsonb_typeof(d -> key) = 'number' and (d ->> key)::numeric between lo and hi)
$$;

create or replace function ralph_private.valid_activity_details(p_category text, d jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  if d is null or jsonb_typeof(d) <> 'object' then
    return false;
  end if;
  case p_category
    when 'meal' then
      return ralph_private.only_keys(d, array['meal_type', 'grams', 'food', 'appetite'])
        and (d ->> 'meal_type') in ('breakfast', 'lunch', 'dinner', 'extra')
        and ralph_private.opt_num(d, 'grams', 0, 2000)
        and ralph_private.opt_in(d, 'appetite', array['all', 'most', 'some', 'none'])
        and (not d ? 'food' or (jsonb_typeof(d -> 'food') = 'string' and char_length(d ->> 'food') <= 80));
    when 'toilet' then
      return ralph_private.only_keys(d, array['type', 'location', 'outcome', 'consistency'])
        and (d ->> 'type') in ('wee', 'poo', 'both')
        and (d ->> 'location') in ('outdoors', 'indoors', 'pad')
        and (d ->> 'outcome') in ('success', 'accident')
        and ralph_private.opt_in(d, 'consistency', array['firm', 'normal', 'soft', 'runny'])
        and (not d ? 'consistency' or (d ->> 'type') in ('poo', 'both'));
    when 'sleep' then
      return ralph_private.only_keys(d, array['kind', 'location', 'crated', 'settled', 'whining'])
        and (d ->> 'kind') in ('nap', 'overnight')
        and ralph_private.opt_in(d, 'location', array['crate', 'bed', 'pen', 'sofa', 'lap', 'other'])
        and ralph_private.opt_bool(d, 'crated')
        and ralph_private.opt_bool(d, 'settled')
        and ralph_private.opt_in(d, 'whining', array['none', 'some', 'lots']);
    when 'activity' then
      return ralph_private.only_keys(d, array['type', 'duration_min', 'setting', 'energy'])
        and (d ->> 'type') in ('walk', 'play', 'enrichment')
        and ralph_private.opt_num(d, 'duration_min', 1, 600)
        and ralph_private.opt_in(d, 'setting', array['indoor', 'outdoor'])
        and ralph_private.opt_in(d, 'energy', array['low', 'medium', 'high']);
    else
      return false;
  end case;
end;
$$;

-- ---------------------------------------------------------------------------
-- Activities (meal, toilet, sleep, activity)
-- ---------------------------------------------------------------------------
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid not null,
  category text not null check (category in ('meal', 'toilet', 'sleep', 'activity')),
  occurred_at timestamptz not null,
  ended_at timestamptz,
  details jsonb not null default '{}'::jsonb,
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  foreign key (pet_id, household_id) references public.pets (id, household_id) on delete cascade,
  check (category = 'sleep' or ended_at is null),
  check (ended_at is null or (ended_at >= occurred_at and ended_at - occurred_at <= interval '24 hours')),
  check (ralph_private.valid_activity_details(category, details))
);
create index activities_household_time_idx on public.activities (household_id, occurred_at desc);
create index activities_pet_cat_time_idx on public.activities (pet_id, category, occurred_at desc);
create index activities_open_sleep_idx on public.activities (pet_id) where category = 'sleep' and ended_at is null;

-- ---------------------------------------------------------------------------
-- Training
-- ---------------------------------------------------------------------------
create table public.training_skills (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (char_length(description) <= 500),
  status text not null default 'not_started'
    check (status in ('not_started', 'learning', 'developing', 'consistent', 'mastered')),
  introduced_on date,
  notes text check (char_length(notes) <= 4000),
  sort_order integer not null default 0,
  is_default boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  unique (id, household_id),
  foreign key (pet_id, household_id) references public.pets (id, household_id) on delete cascade
);
create unique index training_skills_name_uniq
  on public.training_skills (pet_id, lower(btrim(name))) where archived_at is null;
create index training_skills_household_idx on public.training_skills (household_id);

create table public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid not null,
  skill_id uuid not null,
  occurred_at timestamptz not null,
  duration_min smallint check (duration_min between 1 and 240),
  success smallint not null check (success between 1 and 4),
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  foreign key (pet_id, household_id) references public.pets (id, household_id) on delete cascade,
  foreign key (skill_id, household_id) references public.training_skills (id, household_id) on delete cascade
);
create index training_sessions_household_time_idx on public.training_sessions (household_id, occurred_at desc);
create index training_sessions_skill_idx on public.training_sessions (skill_id, occurred_at desc);

-- ---------------------------------------------------------------------------
-- Socialisation
-- ---------------------------------------------------------------------------
create table public.socialisation_experiences (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (char_length(description) <= 500),
  status text not null default 'not_introduced'
    check (status in ('not_introduced', 'introduced', 'comfortable', 'needs_practice')),
  last_exposed_on date,
  notes text check (char_length(notes) <= 4000),
  sort_order integer not null default 0,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  foreign key (pet_id, household_id) references public.pets (id, household_id) on delete cascade
);
create unique index socialisation_name_uniq
  on public.socialisation_experiences (pet_id, lower(btrim(name)));
create index socialisation_household_idx on public.socialisation_experiences (household_id);

-- ---------------------------------------------------------------------------
-- Weight, memories, reminders
-- ---------------------------------------------------------------------------
create table public.weight_records (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid not null,
  measured_on date not null,
  weight_kg numeric(5, 2) not null check (weight_kg > 0 and weight_kg < 60),
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  foreign key (pet_id, household_id) references public.pets (id, household_id) on delete cascade
);
create index weight_records_pet_idx on public.weight_records (pet_id, measured_on desc);
create index weight_records_household_idx on public.weight_records (household_id);

create table public.memories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid not null,
  photo_path text check (char_length(photo_path) <= 300),
  caption text check (char_length(caption) <= 1000),
  taken_on date not null,
  category text not null default 'everyday'
    check (category in ('everyday', 'first', 'training', 'adventure', 'family', 'health', 'other')),
  is_milestone boolean not null default false,
  milestone_title text check (char_length(btrim(milestone_title)) between 1 and 80),
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  foreign key (pet_id, household_id) references public.pets (id, household_id) on delete cascade,
  check (photo_path is not null or caption is not null or milestone_title is not null),
  check (not is_milestone or milestone_title is not null)
);
create index memories_household_idx on public.memories (household_id, taken_on desc, created_at desc);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  pet_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  due_at timestamptz not null,
  repeat text not null default 'none' check (repeat in ('none', 'daily', 'weekly', 'monthly')),
  notes text check (char_length(notes) <= 1000),
  completed_at timestamptz,
  completed_by uuid references public.household_members (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references public.household_members (id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.household_members (id) on delete set null,
  foreign key (pet_id, household_id) references public.pets (id, household_id) on delete cascade
);
create index reminders_household_due_idx on public.reminders (household_id, due_at) where completed_at is null;

-- ---------------------------------------------------------------------------
-- Membership helpers (used by RLS and triggers)
-- ---------------------------------------------------------------------------
create or replace function ralph_private.my_household_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select d.household_id
  from public.member_devices d
  where d.auth_user_id = auth.uid() and d.revoked_at is null
$$;

create or replace function ralph_private.member_id_for(p_household uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select d.member_id
  from public.member_devices d
  where d.auth_user_id = auth.uid() and d.household_id = p_household and d.revoked_at is null
  limit 1
$$;

revoke all on function ralph_private.my_household_ids() from public, anon;
revoke all on function ralph_private.member_id_for(uuid) from public, anon;
grant execute on function ralph_private.my_household_ids() to authenticated;
grant execute on function ralph_private.member_id_for(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Audit stamping: created_by / updated_by always come from the signed-in device,
-- never from the client. household_id and created_* are immutable.
-- ---------------------------------------------------------------------------
create or replace function ralph_private.stamp_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_household uuid;
  v_member uuid;
begin
  if tg_table_name = 'households' then
    v_household := new.id;
  else
    v_household := new.household_id;
  end if;

  v_member := ralph_private.member_id_for(v_household);

  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := new.created_at;
    if auth.uid() is not null then
      -- Signed-in callers can never choose who a record is attributed to.
      new.created_by := coalesce(v_member, new.created_by);
    end if;
    new.updated_by := coalesce(v_member, new.created_by);
  else
    if tg_table_name <> 'households' then
      new.household_id := old.household_id;
    else
      new.id := old.id;
    end if;
    new.created_at := old.created_at;
    -- An unattributed row (created during setup before the device existed) may be
    -- claimed only by the caller's own member id; otherwise attribution is fixed.
    if old.created_by is null and v_member is not null and new.created_by = v_member then
      new.created_by := v_member;
    else
      new.created_by := old.created_by;
    end if;
    new.updated_at := now();
    if auth.uid() is not null or v_member is not null then
      new.updated_by := coalesce(v_member, new.updated_by);
    end if;
  end if;
  return new;
end;
$$;

-- Activities: strip JSON nulls and sanity-check timestamps.
create or replace function ralph_private.prepare_activity()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.details := jsonb_strip_nulls(coalesce(new.details, '{}'::jsonb));
  if new.occurred_at > now() + interval '1 day' then
    raise exception 'occurred_at is too far in the future' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    new.pet_id := old.pet_id;
  end if;
  return new;
end;
$$;

-- Training: first session moves a skill from not started to learning.
create or replace function ralph_private.after_training_session()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.training_skills s
     set status = case when s.status = 'not_started' then 'learning' else s.status end,
         introduced_on = coalesce(s.introduced_on, (new.occurred_at at time zone 'Europe/Dublin')::date)
   where s.id = new.skill_id
     and (s.status = 'not_started' or s.introduced_on is null);
  return null;
end;
$$;

-- Socialisation: stamp last exposure when the status moves off "not introduced".
create or replace function ralph_private.prepare_socialisation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'not_introduced'
     and (tg_op = 'INSERT' or new.status is distinct from old.status)
     and (tg_op = 'INSERT' or new.last_exposed_on is not distinct from old.last_exposed_on) then
    new.last_exposed_on := (now() at time zone 'Europe/Dublin')::date;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'households', 'household_members', 'pets', 'activities', 'training_skills',
    'training_sessions', 'socialisation_experiences', 'weight_records', 'memories', 'reminders'
  ] loop
    execute format(
      'create trigger stamp_audit before insert or update on public.%I
         for each row execute function ralph_private.stamp_audit()', t);
  end loop;
end;
$$;

create trigger prepare_activity before insert or update on public.activities
  for each row execute function ralph_private.prepare_activity();
create trigger after_training_session after insert on public.training_sessions
  for each row execute function ralph_private.after_training_session();
create trigger prepare_socialisation before insert or update on public.socialisation_experiences
  for each row execute function ralph_private.prepare_socialisation();
