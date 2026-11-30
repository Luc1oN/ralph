-- RALPH row level security and privileges.
-- Rule: a signed-in device sees and changes only rows of households it belongs to.
-- The anon role (no session) gets nothing.

do $$
declare
  t text;
begin
  foreach t in array array[
    'households', 'household_members', 'member_devices', 'invitations', 'pets', 'activities',
    'training_skills', 'training_sessions', 'socialisation_experiences', 'weight_records',
    'memories', 'reminders'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- Full read/write tables: household content.
do $$
declare
  t text;
begin
  foreach t in array array[
    'activities', 'training_skills', 'training_sessions', 'socialisation_experiences',
    'weight_records', 'memories', 'reminders'
  ] loop
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format(
      'create policy "household members read" on public.%I for select to authenticated
         using (household_id in (select ralph_private.my_household_ids()))', t);
    execute format(
      'create policy "household members insert" on public.%I for insert to authenticated
         with check (household_id in (select ralph_private.my_household_ids()))', t);
    execute format(
      'create policy "household members update" on public.%I for update to authenticated
         using (household_id in (select ralph_private.my_household_ids()))
         with check (household_id in (select ralph_private.my_household_ids()))', t);
    execute format(
      'create policy "household members delete" on public.%I for delete to authenticated
         using (household_id in (select ralph_private.my_household_ids()))', t);
  end loop;
end;
$$;

-- Pets: read + update (creation happens in create_household; multi-pet is post-MVP).
grant select, update on table public.pets to authenticated;
create policy "household members read" on public.pets for select to authenticated
  using (household_id in (select ralph_private.my_household_ids()));
create policy "household members update" on public.pets for update to authenticated
  using (household_id in (select ralph_private.my_household_ids()))
  with check (household_id in (select ralph_private.my_household_ids()));

-- Households: read + rename.
grant select on table public.households to authenticated;
grant update (name) on table public.households to authenticated;
create policy "household members read" on public.households for select to authenticated
  using (id in (select ralph_private.my_household_ids()));
create policy "household members rename" on public.households for update to authenticated
  using (id in (select ralph_private.my_household_ids()))
  with check (id in (select ralph_private.my_household_ids()));

-- Members: read all in household; only display_name is editable. Joining is RPC-only.
grant select on table public.household_members to authenticated;
grant update (display_name) on table public.household_members to authenticated;
create policy "household members read" on public.household_members for select to authenticated
  using (household_id in (select ralph_private.my_household_ids()));
create policy "household members rename" on public.household_members for update to authenticated
  using (household_id in (select ralph_private.my_household_ids()))
  with check (household_id in (select ralph_private.my_household_ids()));

-- Devices: read-only (link/revoke via RPC).
grant select (id, household_id, member_id, label, created_at, last_seen_at, revoked_at, revoked_by)
  on table public.member_devices to authenticated;
create policy "household members read" on public.member_devices for select to authenticated
  using (household_id in (select ralph_private.my_household_ids()));

-- Invitations: read-only, and never the token hash.
grant select (id, household_id, kind, display_name, member_id, expires_at, created_at, created_by,
              redeemed_at, redeemed_by_member, revoked_at, revoked_by)
  on table public.invitations to authenticated;
create policy "household members read" on public.invitations for select to authenticated
  using (household_id in (select ralph_private.my_household_ids()));
