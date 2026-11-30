-- RALPH server-side functions: household setup, invitations, device links.
-- All are SECURITY DEFINER with an empty search_path; no service-role key is ever needed.

-- ---------------------------------------------------------------------------
-- Code helpers. Codes are 16 Crockford-base32 characters (80 bits of randomness).
-- Only sha256(code) is stored.
-- ---------------------------------------------------------------------------
create or replace function ralph_private.normalise_code(p text)
returns text language sql immutable set search_path = '' as $$
  select translate(upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z]', '', 'g')), 'ILO', '110')
$$;

create or replace function ralph_private.hash_code(p text)
returns bytea language sql immutable set search_path = '' as $$
  select extensions.digest(ralph_private.normalise_code(p), 'sha256')
$$;

create or replace function ralph_private.random_code(p_len integer default 16)
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  bytes bytea := extensions.gen_random_bytes(p_len);
  result text := '';
  i integer;
begin
  -- 256 is a multiple of 32, so `byte % 32` is unbiased.
  for i in 0 .. p_len - 1 loop
    result := result || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return result;
end;
$$;

create or replace function ralph_private.current_device()
returns public.member_devices language sql stable security definer set search_path = '' as $$
  select d.*
  from public.member_devices d
  where d.auth_user_id = auth.uid() and d.revoked_at is null
  order by d.created_at
  limit 1
$$;

-- Default training skills and socialisation checklist for a new pet.
create or replace function ralph_private.seed_pet(p_household uuid, p_pet uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.training_skills (household_id, pet_id, name, description, sort_order, is_default)
  select p_household, p_pet, s.name, s.description, s.ord, true
  from (values
    ('Sit', 'Bottom to the floor on cue.', 10),
    ('Stay', 'Holds position until released.', 20),
    ('Come', 'Comes to you when called at home.', 30),
    ('Down', 'Lies down on cue.', 40),
    ('Leave it', 'Turns away from something tempting.', 50),
    ('Crate settling', 'Settles calmly in the crate.', 60),
    ('Recall', 'Comes back reliably outdoors, around distractions.', 70),
    ('Lead introduction', 'Comfortable wearing a collar and walking on a lead.', 80),
    ('Toilet signalling', 'Lets you know when he needs to go out.', 90)
  ) as s (name, description, ord);

  insert into public.socialisation_experiences (household_id, pet_id, name, description, sort_order, is_default)
  select p_household, p_pet, s.name, s.description, s.ord, true
  from (values
    ('Household noises', 'Washing machine, kettle, doorbell, pots and pans.', 10),
    ('Vacuum cleaner', 'Start at a distance, switched off, then on.', 20),
    ('Car journeys', 'Short, calm trips that end somewhere nice.', 30),
    ('Different surfaces', 'Grass, gravel, tiles, wet ground, steps.', 40),
    ('Visitors', 'New people coming into the home.', 50),
    ('Children', 'Calm, supervised meetings.', 60),
    ('Grooming equipment', 'Brush, comb, clippers, dryer, nail trims.', 70),
    ('Vet visits', 'Including happy visits with no treatment.', 80),
    ('New environments', 'Shops, cafés, parks, busy streets.', 90),
    ('Other dogs', 'Only calm, vaccinated dogs, when it is appropriate and safe.', 100)
  ) as s (name, description, ord);
end;
$$;

-- ---------------------------------------------------------------------------
-- Public RPCs
-- ---------------------------------------------------------------------------

-- Is first-time setup still open? (Closed automatically once Ralph's Pack exists.)
create or replace function public.ralph_setup_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('open', s.allow_new_households) from ralph_private.settings s where s.id
$$;

-- Who am I on this device?
create or replace function public.ralph_context()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  d public.member_devices;
  result jsonb;
begin
  if auth.uid() is null then
    return null;
  end if;
  d := ralph_private.current_device();
  if d.id is null then
    return null;
  end if;
  if d.last_seen_at < now() - interval '10 minutes' then
    update public.member_devices set last_seen_at = now() where id = d.id;
  end if;
  select jsonb_build_object(
           'household', jsonb_build_object('id', h.id, 'name', h.name, 'timezone', h.timezone),
           'member', jsonb_build_object('id', m.id, 'display_name', m.display_name, 'role', m.role),
           'device_id', d.id)
    into result
    from public.households h
    join public.household_members m on m.id = d.member_id
   where h.id = d.household_id;
  return result;
end;
$$;

-- First-time setup: household + owner + this device + pet + seed data, then close setup.
create or replace function public.ralph_create_household(
  p_household_name text,
  p_member_name text,
  p_pet jsonb,
  p_device_label text default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_open boolean;
  v_household uuid;
  v_member uuid;
  v_device uuid;
  v_pet uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from public.member_devices where auth_user_id = v_uid and revoked_at is null) then
    raise exception 'already_member';
  end if;

  select allow_new_households into v_open from ralph_private.settings where id for update;
  if not coalesce(v_open, false) then
    raise exception 'setup_closed';
  end if;

  if char_length(btrim(coalesce(p_member_name, ''))) not between 1 and 40 then
    raise exception 'invalid_name';
  end if;

  insert into public.households (name)
  values (coalesce(nullif(btrim(p_household_name), ''), 'Ralph''s Pack'))
  returning id into v_household;

  insert into public.household_members (household_id, display_name, role)
  values (v_household, btrim(p_member_name), 'owner')
  returning id into v_member;

  insert into public.member_devices (household_id, member_id, auth_user_id, label)
  values (v_household, v_member, v_uid, nullif(btrim(p_device_label), ''))
  returning id into v_device;

  -- Now that the device exists, attribute the setup rows to the owner.
  update public.households set created_by = v_member where id = v_household;
  update public.household_members set created_by = v_member where id = v_member;

  insert into public.pets (
    household_id, name, breed, sex, date_of_birth, date_joined, food_brand, food_per_meal_g, meals_per_day
  ) values (
    v_household,
    coalesce(nullif(btrim(p_pet ->> 'name'), ''), 'Ralph'),
    coalesce(nullif(btrim(p_pet ->> 'breed'), ''), 'Miniature Poodle'),
    nullif(p_pet ->> 'sex', ''),
    nullif(p_pet ->> 'date_of_birth', '')::date,
    nullif(p_pet ->> 'date_joined', '')::date,
    nullif(btrim(p_pet ->> 'food_brand'), ''),
    nullif(p_pet ->> 'food_per_meal_g', '')::smallint,
    coalesce(nullif(p_pet ->> 'meals_per_day', '')::smallint, 3)
  )
  returning id into v_pet;

  perform ralph_private.seed_pet(v_household, v_pet);

  update ralph_private.settings set allow_new_households = false where id;

  return jsonb_build_object(
    'household_id', v_household, 'member_id', v_member, 'pet_id', v_pet, 'device_id', v_device);
end;
$$;

-- Create an invitation (kind 'member') or a device link (kind 'device').
-- Returns the plain code exactly once.
create or replace function public.ralph_create_invitation(
  p_kind text,
  p_display_name text default null,
  p_member_id uuid default null,
  p_ttl_minutes integer default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  d public.member_devices;
  v_code text;
  v_ttl integer;
  v_target uuid;
  v_name text;
  v_id uuid;
  v_expires timestamptz;
begin
  d := ralph_private.current_device();
  if d.id is null then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('member', 'device') then
    raise exception 'invalid_kind';
  end if;

  if (select count(*) from public.invitations i
       where i.household_id = d.household_id and i.redeemed_at is null
         and i.revoked_at is null and i.expires_at > now()) >= 20 then
    raise exception 'too_many_open_invitations';
  end if;

  if p_kind = 'member' then
    v_name := btrim(coalesce(p_display_name, ''));
    if char_length(v_name) not between 1 and 40 then
      raise exception 'invalid_name';
    end if;
    if exists (select 1 from public.household_members m
                where m.household_id = d.household_id and lower(btrim(m.display_name)) = lower(v_name)) then
      raise exception 'name_taken';
    end if;
    v_ttl := coalesce(p_ttl_minutes, 72 * 60);
  else
    v_target := coalesce(p_member_id, d.member_id);
    if not exists (select 1 from public.household_members m
                    where m.id = v_target and m.household_id = d.household_id) then
      raise exception 'member_not_found';
    end if;
    v_ttl := coalesce(p_ttl_minutes, 30);
  end if;

  v_ttl := least(greatest(v_ttl, 5), 7 * 24 * 60);
  v_expires := now() + make_interval(mins => v_ttl);
  v_code := ralph_private.random_code(16);

  insert into public.invitations (household_id, kind, token_hash, display_name, member_id, expires_at, created_by)
  values (d.household_id, p_kind, ralph_private.hash_code(v_code),
          case when p_kind = 'member' then v_name end, v_target, v_expires, d.member_id)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'code', v_code, 'expires_at', v_expires, 'kind', p_kind);
end;
$$;

-- Look at an invitation before joining (works before signing in).
create or replace function public.ralph_preview_invitation(p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  i public.invitations;
begin
  if char_length(ralph_private.normalise_code(p_code)) <> 16 then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into i from public.invitations where token_hash = ralph_private.hash_code(p_code);
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  if i.revoked_at is not null then
    return jsonb_build_object('status', 'revoked');
  elsif i.redeemed_at is not null then
    return jsonb_build_object('status', 'used');
  elsif i.expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  return jsonb_build_object(
    'status', 'valid',
    'kind', i.kind,
    'expires_at', i.expires_at,
    'household_name', (select h.name from public.households h where h.id = i.household_id),
    'invited_by', (select m.display_name from public.household_members m where m.id = i.created_by),
    'display_name', coalesce(i.display_name,
                             (select m.display_name from public.household_members m where m.id = i.member_id)),
    'already_member', exists (select 1 from public.member_devices d
                               where d.auth_user_id = auth.uid() and d.revoked_at is null));
end;
$$;

-- Redeem an invitation or device link for the signed-in (anonymous) user.
create or replace function public.ralph_redeem_invitation(
  p_code text,
  p_display_name text default null,
  p_device_label text default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  i public.invitations;
  v_member uuid;
  v_device uuid;
  v_name text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into i from public.invitations
   where token_hash = ralph_private.hash_code(p_code)
   for update;
  if not found then
    raise exception 'invalid_code';
  elsif i.revoked_at is not null then
    raise exception 'revoked';
  elsif i.redeemed_at is not null then
    raise exception 'already_used';
  elsif i.expires_at <= now() then
    raise exception 'expired';
  end if;

  if exists (select 1 from public.member_devices d where d.auth_user_id = v_uid and d.revoked_at is null) then
    raise exception 'already_member';
  end if;

  if i.kind = 'member' then
    v_name := btrim(coalesce(nullif(btrim(p_display_name), ''), i.display_name));
    if char_length(v_name) not between 1 and 40 then
      raise exception 'invalid_name';
    end if;
    if exists (select 1 from public.household_members m
                where m.household_id = i.household_id and lower(btrim(m.display_name)) = lower(v_name)) then
      raise exception 'name_taken';
    end if;
    insert into public.household_members (household_id, display_name, role, created_by)
    values (i.household_id, v_name, 'member', i.created_by)
    returning id into v_member;
  else
    v_member := i.member_id;
  end if;

  insert into public.member_devices (household_id, member_id, auth_user_id, label)
  values (i.household_id, v_member, v_uid, nullif(btrim(p_device_label), ''))
  on conflict (auth_user_id, household_id) do update
    set member_id = excluded.member_id,
        label = excluded.label,
        revoked_at = null,
        revoked_by = null,
        created_at = now(),
        last_seen_at = now()
  returning id into v_device;

  update public.invitations
     set redeemed_at = now(), redeemed_by_member = v_member, redeemed_by_device = v_device
   where id = i.id;

  return jsonb_build_object('household_id', i.household_id, 'member_id', v_member, 'device_id', v_device);
end;
$$;

create or replace function public.ralph_revoke_invitation(p_invitation_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_household uuid;
  v_member uuid;
begin
  select household_id into v_household from public.invitations where id = p_invitation_id;
  v_member := ralph_private.member_id_for(v_household);
  if v_household is null or v_member is null then
    raise exception 'not_found';
  end if;
  update public.invitations
     set revoked_at = now(), revoked_by = v_member
   where id = p_invitation_id and redeemed_at is null and revoked_at is null;
end;
$$;

create or replace function public.ralph_revoke_device(p_device_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  dv public.member_devices;
  v_member uuid;
begin
  select * into dv from public.member_devices where id = p_device_id and revoked_at is null for update;
  if not found then
    raise exception 'not_found';
  end if;
  v_member := ralph_private.member_id_for(dv.household_id);
  if v_member is null then
    raise exception 'not_found';
  end if;
  if (select count(*) from public.member_devices
       where household_id = dv.household_id and revoked_at is null) <= 1 then
    raise exception 'last_device';
  end if;
  update public.member_devices set revoked_at = now(), revoked_by = v_member where id = p_device_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function ralph_private.normalise_code(text) from public, anon, authenticated;
revoke all on function ralph_private.hash_code(text) from public, anon, authenticated;
revoke all on function ralph_private.random_code(integer) from public, anon, authenticated;
revoke all on function ralph_private.current_device() from public, anon, authenticated;
revoke all on function ralph_private.seed_pet(uuid, uuid) from public, anon, authenticated;

revoke all on function public.ralph_setup_status() from public, anon, authenticated;
revoke all on function public.ralph_context() from public, anon, authenticated;
revoke all on function public.ralph_create_household(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.ralph_create_invitation(text, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.ralph_preview_invitation(text) from public, anon, authenticated;
revoke all on function public.ralph_redeem_invitation(text, text, text) from public, anon, authenticated;
revoke all on function public.ralph_revoke_invitation(uuid) from public, anon, authenticated;
revoke all on function public.ralph_revoke_device(uuid) from public, anon, authenticated;

grant execute on function public.ralph_setup_status() to anon, authenticated;
grant execute on function public.ralph_preview_invitation(text) to anon, authenticated;
grant execute on function public.ralph_context() to authenticated;
grant execute on function public.ralph_create_household(text, text, jsonb, text) to authenticated;
grant execute on function public.ralph_create_invitation(text, text, uuid, integer) to authenticated;
grant execute on function public.ralph_redeem_invitation(text, text, text) to authenticated;
grant execute on function public.ralph_revoke_invitation(uuid) to authenticated;
grant execute on function public.ralph_revoke_device(uuid) to authenticated;
