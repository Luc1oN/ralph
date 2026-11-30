-- RALPH database security test suite.
--
-- Run the whole file as one statement (Supabase SQL editor or the MCP execute_sql tool).
-- It simulates signed-in devices by setting `request.jwt.claims` + `role`, exercises RLS,
-- invitations and triggers, and ALWAYS ends by raising an exception so every change is
-- rolled back. Success looks like:   ERROR: RALPH_TESTS_PASSED (NN checks)
-- Any other error message names the check that failed.

do $$
declare
  u_shane uuid := gen_random_uuid();
  u_abbie uuid := gen_random_uuid();
  u_abbie_app uuid := gen_random_uuid();
  u_stranger uuid := gen_random_uuid();
  u_mallory uuid := gen_random_uuid();
  r jsonb;
  hh uuid; pet uuid; m_shane uuid; m_abbie uuid;
  hh2 uuid; pet2 uuid;
  code text; code2 text; code3 text; dev_code text;
  inv2 uuid; inv3 uuid;
  act1 uuid; act2 uuid; act_m uuid; dev_app uuid;
  n integer;
  checks integer := 0;
  ok boolean;
  prev_open boolean;
begin
  select allow_new_households into prev_open from ralph_private.settings;
  update ralph_private.settings set allow_new_households = true;

  insert into auth.users (id, aud, role, is_anonymous)
  values (u_shane, 'authenticated', 'authenticated', true),
         (u_abbie, 'authenticated', 'authenticated', true),
         (u_abbie_app, 'authenticated', 'authenticated', true),
         (u_stranger, 'authenticated', 'authenticated', true),
         (u_mallory, 'authenticated', 'authenticated', true);

  -- ===== Shane sets up Ralph's Pack ======================================
  perform set_config('request.jwt.claims', json_build_object('sub', u_shane, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  if public.ralph_context() is not null then raise exception 'FAIL 1: context before setup should be null'; end if;
  checks := checks + 1;

  r := public.ralph_create_household('Ralph''s Pack', 'Shane',
         '{"name":"Ralph","breed":"Miniature Poodle","date_of_birth":"2026-09-01","date_joined":"2026-11-01"}'::jsonb, 'iPhone');
  hh := (r ->> 'household_id')::uuid; pet := (r ->> 'pet_id')::uuid; m_shane := (r ->> 'member_id')::uuid;

  r := public.ralph_context();
  if r -> 'member' ->> 'display_name' <> 'Shane' or (r -> 'household' ->> 'id')::uuid <> hh then
    raise exception 'FAIL 2: context after setup is wrong: %', r;
  end if;
  checks := checks + 1;

  select count(*) into n from public.training_skills where household_id = hh;
  if n <> 9 then raise exception 'FAIL 3: expected 9 seeded skills, got %', n; end if;
  select count(*) into n from public.socialisation_experiences where household_id = hh;
  if n <> 10 then raise exception 'FAIL 4: expected 10 socialisation items, got %', n; end if;
  checks := checks + 2;

  select (created_by = m_shane) into ok from public.households where id = hh;
  if not ok then raise exception 'FAIL 5: household not attributed to Shane'; end if;
  checks := checks + 1;

  -- Attribution cannot be spoofed.
  insert into public.activities (household_id, pet_id, category, occurred_at, details, created_by)
  values (hh, pet, 'meal', now(), '{"meal_type":"breakfast","grams":40,"appetite":"all"}', gen_random_uuid())
  returning id into act1;
  select (created_by = m_shane and updated_by = m_shane) into ok from public.activities where id = act1;
  if not ok then raise exception 'FAIL 6: created_by was spoofable'; end if;
  checks := checks + 1;

  -- Detail validation.
  begin
    insert into public.activities (household_id, pet_id, category, occurred_at, details)
    values (hh, pet, 'toilet', now(), '{"type":"wee","location":"kitchen","outcome":"success"}');
    raise exception 'FAIL 7: invalid toilet location accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.activities (household_id, pet_id, category, occurred_at, details)
    values (hh, pet, 'toilet', now(), '{"type":"wee","location":"outdoors","outcome":"success","consistency":"firm"}');
    raise exception 'FAIL 8: consistency accepted for a wee';
  exception when check_violation then null;
  end;
  begin
    insert into public.activities (household_id, pet_id, category, occurred_at, ended_at, details)
    values (hh, pet, 'sleep', now(), now() - interval '1 hour', '{"kind":"nap"}');
    raise exception 'FAIL 9: sleep ending before it started accepted';
  exception when check_violation then null;
  end;
  checks := checks + 3;

  -- Sleep crossing midnight is fine; JSON nulls are stripped.
  insert into public.activities (household_id, pet_id, category, occurred_at, ended_at, details)
  values (hh, pet, 'sleep', '2026-11-29 22:30+00', '2026-11-30 06:45+00',
          '{"kind":"overnight","location":"crate","crated":true,"settled":true,"whining":null}');
  checks := checks + 1;

  -- Training session promotes the skill to "learning".
  insert into public.training_sessions (household_id, pet_id, skill_id, occurred_at, duration_min, success)
  select hh, pet, id, now(), 5, 3 from public.training_skills where household_id = hh and name = 'Sit';
  select (status = 'learning' and introduced_on is not null) into ok
    from public.training_skills where household_id = hh and name = 'Sit';
  if not ok then raise exception 'FAIL 10: training session did not start the skill'; end if;
  checks := checks + 1;

  -- Hidden columns.
  begin
    perform token_hash from public.invitations;
    raise exception 'FAIL 11: token_hash readable';
  exception when insufficient_privilege then null;
  end;
  begin
    perform auth_user_id from public.member_devices;
    raise exception 'FAIL 12: auth_user_id readable';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.household_members set role = 'member' where id = m_shane;
    raise exception 'FAIL 13: role was updatable';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.household_members (household_id, display_name) values (hh, 'Intruder');
    raise exception 'FAIL 14: members insertable directly';
  exception when insufficient_privilege then null;
  end;
  checks := checks + 4;

  -- ===== Setup is now closed =============================================
  perform set_config('request.jwt.claims', json_build_object('sub', u_stranger, 'role', 'authenticated')::text, true);
  begin
    perform public.ralph_create_household('Fake Pack', 'Stranger', '{}'::jsonb);
    raise exception 'FAIL 15: setup should be closed';
  exception when raise_exception then
    if sqlerrm <> 'setup_closed' then raise; end if;
  end;
  select count(*) into n from public.activities;
  if n <> 0 then raise exception 'FAIL 16: stranger can see % activities', n; end if;
  checks := checks + 2;

  -- ===== Invitation for Abbie ============================================
  perform set_config('request.jwt.claims', json_build_object('sub', u_shane, 'role', 'authenticated')::text, true);
  r := public.ralph_create_invitation('member', 'Abbie');
  code := r ->> 'code';
  if char_length(code) <> 16 then raise exception 'FAIL 17: bad code %', code; end if;
  begin
    perform public.ralph_create_invitation('member', 'shane');
    raise exception 'FAIL 18: duplicate member name allowed';
  exception when raise_exception then
    if sqlerrm <> 'name_taken' then raise; end if;
  end;
  checks := checks + 2;

  perform set_config('request.jwt.claims', json_build_object('sub', u_abbie, 'role', 'authenticated')::text, true);
  -- Lower-case, dashed, with look-alike letters still works (Crockford normalisation).
  r := public.ralph_preview_invitation(lower(substr(code, 1, 4) || '-' || substr(code, 5, 4) || ' ' || substr(code, 9)));
  if r ->> 'status' <> 'valid' or r ->> 'invited_by' <> 'Shane' or r ->> 'display_name' <> 'Abbie' then
    raise exception 'FAIL 19: preview wrong: %', r;
  end if;
  r := public.ralph_redeem_invitation(code, 'Abbie', 'Abbie iPhone');
  m_abbie := (r ->> 'member_id')::uuid;
  if (r ->> 'household_id')::uuid <> hh then raise exception 'FAIL 20: Abbie joined the wrong household'; end if;
  checks := checks + 2;

  select count(*) into n from public.activities where household_id = hh;
  if n < 2 then raise exception 'FAIL 21: Abbie cannot see shared activities (%)', n; end if;
  insert into public.activities (household_id, pet_id, category, occurred_at, details)
  values (hh, pet, 'toilet', now(), '{"type":"both","location":"outdoors","outcome":"success","consistency":"normal"}')
  returning id into act2;
  select (created_by = m_abbie) into ok from public.activities where id = act2;
  if not ok then raise exception 'FAIL 22: Abbie''s entry not attributed to Abbie'; end if;
  update public.activities set notes = 'edited by Abbie' where id = act1;
  select (created_by = m_shane and updated_by = m_abbie) into ok from public.activities where id = act1;
  if not ok then raise exception 'FAIL 23: edit attribution wrong'; end if;
  checks := checks + 3;

  -- Re-use is blocked.
  perform set_config('request.jwt.claims', json_build_object('sub', u_stranger, 'role', 'authenticated')::text, true);
  if public.ralph_preview_invitation(code) ->> 'status' <> 'used' then raise exception 'FAIL 24: used code still previews'; end if;
  begin
    perform public.ralph_redeem_invitation(code, 'Stranger');
    raise exception 'FAIL 25: invitation redeemed twice';
  exception when raise_exception then
    if sqlerrm <> 'already_used' then raise; end if;
  end;
  checks := checks + 2;

  -- Expiry.
  perform set_config('request.jwt.claims', json_build_object('sub', u_shane, 'role', 'authenticated')::text, true);
  r := public.ralph_create_invitation('member', 'Visitor');
  code2 := r ->> 'code'; inv2 := (r ->> 'id')::uuid;
  perform set_config('role', 'postgres', true);
  update public.invitations set created_at = now() - interval '4 days', expires_at = now() - interval '1 second' where id = inv2;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_stranger, 'role', 'authenticated')::text, true);
  if public.ralph_preview_invitation(code2) ->> 'status' <> 'expired' then raise exception 'FAIL 26: expired code previews valid'; end if;
  begin
    perform public.ralph_redeem_invitation(code2, 'Visitor');
    raise exception 'FAIL 27: expired invitation redeemed';
  exception when raise_exception then
    if sqlerrm <> 'expired' then raise; end if;
  end;
  checks := checks + 2;

  -- Revocation.
  perform set_config('request.jwt.claims', json_build_object('sub', u_shane, 'role', 'authenticated')::text, true);
  r := public.ralph_create_invitation('member', 'Guest');
  code3 := r ->> 'code'; inv3 := (r ->> 'id')::uuid;
  perform public.ralph_revoke_invitation(inv3);
  perform set_config('request.jwt.claims', json_build_object('sub', u_stranger, 'role', 'authenticated')::text, true);
  begin
    perform public.ralph_redeem_invitation(code3, 'Guest');
    raise exception 'FAIL 28: revoked invitation redeemed';
  exception when raise_exception then
    if sqlerrm <> 'revoked' then raise; end if;
  end;
  begin
    perform public.ralph_redeem_invitation('0000-0000-0000-0000', 'Guest');
    raise exception 'FAIL 29: made-up code redeemed';
  exception when raise_exception then
    if sqlerrm <> 'invalid_code' then raise; end if;
  end;
  checks := checks + 2;

  -- ===== Device link: Abbie's installed app becomes Abbie ================
  perform set_config('request.jwt.claims', json_build_object('sub', u_abbie, 'role', 'authenticated')::text, true);
  dev_code := public.ralph_create_invitation('device') ->> 'code';
  perform set_config('request.jwt.claims', json_build_object('sub', u_abbie_app, 'role', 'authenticated')::text, true);
  r := public.ralph_preview_invitation(dev_code);
  if r ->> 'kind' <> 'device' or r ->> 'display_name' <> 'Abbie' then raise exception 'FAIL 30: device preview wrong: %', r; end if;
  r := public.ralph_redeem_invitation(dev_code, null, 'Abbie home screen');
  dev_app := (r ->> 'device_id')::uuid;
  if (r ->> 'member_id')::uuid <> m_abbie then raise exception 'FAIL 31: device linked to wrong member'; end if;
  insert into public.weight_records (household_id, pet_id, measured_on, weight_kg) values (hh, pet, current_date, 2.4);
  select (created_by = m_abbie) into ok from public.weight_records where household_id = hh limit 1;
  if not ok then raise exception 'FAIL 32: second device not attributed to Abbie'; end if;
  checks := checks + 3;

  -- ===== A second, unrelated household ===================================
  perform set_config('role', 'postgres', true);
  update ralph_private.settings set allow_new_households = true;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u_mallory, 'role', 'authenticated')::text, true);
  r := public.ralph_create_household('Other Pack', 'Mallory', '{"name":"Rex"}'::jsonb);
  hh2 := (r ->> 'household_id')::uuid; pet2 := (r ->> 'pet_id')::uuid;
  insert into public.activities (household_id, pet_id, category, occurred_at, details)
  values (hh2, pet2, 'meal', now(), '{"meal_type":"dinner"}') returning id into act_m;

  select count(*) into n from public.activities where household_id = hh;
  if n <> 0 then raise exception 'FAIL 33: Mallory sees Ralph''s activities'; end if;
  select count(*) into n from public.household_members where household_id = hh;
  if n <> 0 then raise exception 'FAIL 34: Mallory sees Ralph''s members'; end if;
  begin
    insert into public.activities (household_id, pet_id, category, occurred_at, details)
    values (hh, pet, 'meal', now(), '{"meal_type":"dinner"}');
    raise exception 'FAIL 35: Mallory wrote into Ralph''s household';
  exception when insufficient_privilege then null;
  end;
  begin
    -- Own household id but someone else's pet: blocked by the composite foreign key.
    insert into public.activities (household_id, pet_id, category, occurred_at, details)
    values (hh2, pet, 'meal', now(), '{"meal_type":"dinner"}');
    raise exception 'FAIL 36: cross-household pet reference accepted';
  exception when foreign_key_violation then null;
  end;
  update public.activities set notes = 'hacked' where id = act1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 37: Mallory updated Ralph''s activity'; end if;
  delete from public.activities where id = act1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 38: Mallory deleted Ralph''s activity'; end if;
  begin
    perform public.ralph_create_invitation('device', null, m_abbie);
    raise exception 'FAIL 39: Mallory created a device link for Abbie';
  exception when raise_exception then
    if sqlerrm <> 'member_not_found' then raise; end if;
  end;
  begin
    perform public.ralph_revoke_device(dev_app);
    raise exception 'FAIL 40: Mallory revoked Abbie''s device';
  exception when raise_exception then
    if sqlerrm <> 'not_found' then raise; end if;
  end;
  if ralph_private.can_access_object(hh::text || '/memories/x.jpg') then
    raise exception 'FAIL 41: Mallory can access Ralph''s photos';
  end if;
  if not ralph_private.can_access_object(hh2::text || '/memories/x.jpg') then
    raise exception 'FAIL 42: Mallory cannot access her own photos';
  end if;
  checks := checks + 10;

  perform set_config('request.jwt.claims', json_build_object('sub', u_shane, 'role', 'authenticated')::text, true);
  select count(*) into n from public.activities where id = act_m;
  if n <> 0 then raise exception 'FAIL 43: Shane sees Mallory''s activity'; end if;
  if not ralph_private.can_access_object(hh::text || '/pets/ralph.jpg') then
    raise exception 'FAIL 44: Shane cannot access his own photos';
  end if;
  if ralph_private.can_access_object('not-a-uuid/x.jpg') then
    raise exception 'FAIL 45: malformed path allowed';
  end if;
  checks := checks + 3;

  -- ===== Device revocation ===============================================
  perform public.ralph_revoke_device(dev_app);
  perform set_config('request.jwt.claims', json_build_object('sub', u_abbie_app, 'role', 'authenticated')::text, true);
  if public.ralph_context() is not null then raise exception 'FAIL 46: revoked device still has context'; end if;
  select count(*) into n from public.activities;
  if n <> 0 then raise exception 'FAIL 47: revoked device still sees data'; end if;
  checks := checks + 2;

  -- ===== Signed-out visitors get nothing =================================
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'anon', true);
  begin
    perform 1 from public.activities;
    raise exception 'FAIL 48: anon can read activities';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ralph_context();
    raise exception 'FAIL 49: anon can call ralph_context';
  exception when insufficient_privilege then null;
  end;
  if public.ralph_preview_invitation('garbage') ->> 'status' <> 'invalid' then
    raise exception 'FAIL 50: preview of garbage not invalid';
  end if;
  checks := checks + 3;

  perform set_config('role', 'postgres', true);
  raise exception 'RALPH_TESTS_PASSED (% checks)', checks;
end;
$$;
