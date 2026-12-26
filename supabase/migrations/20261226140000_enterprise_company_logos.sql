-- Company logos picked from a phone or computer. Anyone can see a logo (clients do); only the company's owner or admin can add or remove it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-logos', 'company-logos', true, 1048576, array['image/png','image/jpeg'])
on conflict (id) do nothing;

-- Files are kept as <company id>/<random name>.png
create or replace function private.enterprise_owns_logo(p_name text) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select case when p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[A-Za-z0-9-]{1,60}\.(png|jpg)$'
    then private.enterprise_has_workspace_role(split_part(p_name, '/', 1)::uuid, array['owner','admin']) else false end;
$$;
revoke all on function private.enterprise_owns_logo(text) from public, anon;
grant execute on function private.enterprise_owns_logo(text) to authenticated;

drop policy if exists company_logos_add on storage.objects;
create policy company_logos_add on storage.objects for insert to authenticated with check (bucket_id = 'company-logos' and private.enterprise_owns_logo(name));
drop policy if exists company_logos_see on storage.objects;
create policy company_logos_see on storage.objects for select to authenticated using (bucket_id = 'company-logos' and private.enterprise_owns_logo(name));
drop policy if exists company_logos_remove on storage.objects;
create policy company_logos_remove on storage.objects for delete to authenticated using (bucket_id = 'company-logos' and private.enterprise_owns_logo(name));
