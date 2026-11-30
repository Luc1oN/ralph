-- RALPH photo storage (private bucket) and Realtime publication.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ralph-media', 'ralph-media', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Object keys look like `<household_id>/<folder>/<uuid>.jpg`.
create or replace function ralph_private.can_access_object(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[1] in (select h::text from ralph_private.my_household_ids() as h)
$$;
revoke all on function ralph_private.can_access_object(text) from public, anon;
grant execute on function ralph_private.can_access_object(text) to authenticated;

create policy "ralph members read media" on storage.objects for select to authenticated
  using (bucket_id = 'ralph-media' and ralph_private.can_access_object(name));
create policy "ralph members upload media" on storage.objects for insert to authenticated
  with check (bucket_id = 'ralph-media' and ralph_private.can_access_object(name));
create policy "ralph members update media" on storage.objects for update to authenticated
  using (bucket_id = 'ralph-media' and ralph_private.can_access_object(name))
  with check (bucket_id = 'ralph-media' and ralph_private.can_access_object(name));
create policy "ralph members delete media" on storage.objects for delete to authenticated
  using (bucket_id = 'ralph-media' and ralph_private.can_access_object(name));

-- Realtime: stream household changes to both phones.
alter publication supabase_realtime add table
  public.activities,
  public.training_sessions,
  public.training_skills,
  public.socialisation_experiences,
  public.weight_records,
  public.memories,
  public.reminders,
  public.pets,
  public.household_members,
  public.households;
