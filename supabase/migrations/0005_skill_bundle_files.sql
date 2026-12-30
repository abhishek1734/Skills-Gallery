-- Store supporting files (references/, scripts/, assets/) separately on skill submissions
-- with private Storage bucket + RLS policies restricting unapproved files to admins & submitters.

alter table public.skills
  add column if not exists bundle_files jsonb not null default '[]'::jsonb;

-- Private storage bucket for binary assets attached to skill bundles
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'skill-bundles',
  'skill-bundles',
  false,
  1572864, -- 1.5 MB per binary asset
  array[
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'application/pdf',
    'application/octet-stream'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 1572864;

-- Allow authenticated users to upload binary assets only under their own user id prefix
drop policy if exists "skill_bundles_insert_own" on storage.objects;
create policy "skill_bundles_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'skill-bundles'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Allow the submitter or an admin to read unapproved bundle files
drop policy if exists "skill_bundles_select_owner_or_admin" on storage.objects;
create policy "skill_bundles_select_owner_or_admin"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'skill-bundles'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.role = 'admin'
      )
    )
  );

-- Allow the submitter or an admin to delete their own bundle files
drop policy if exists "skill_bundles_delete_owner_or_admin" on storage.objects;
create policy "skill_bundles_delete_owner_or_admin"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'skill-bundles'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.role = 'admin'
      )
    )
  );

grant select, insert, update, delete on public.skills to service_role;
