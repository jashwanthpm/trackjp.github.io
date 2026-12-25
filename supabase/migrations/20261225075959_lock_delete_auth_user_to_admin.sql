-- Deleting a login was open to anyone. Only a signed-in admin (listed in public.admins) may do it now.
create or replace function public.delete_auth_user(target_user_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from auth.users where id = target_user_id;
end $$;
revoke all on function public.delete_auth_user(uuid) from public, anon;
grant execute on function public.delete_auth_user(uuid) to authenticated;
