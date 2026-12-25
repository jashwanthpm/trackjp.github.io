set local lock_timeout='4s';
-- Closes four holes found in the function review:
-- 1. notifications were open to everyone, 2. shooter lookups gave out phone/UPI/bank without sign-in,
-- 3. share links could point at someone else's account, 4. every subscription was public.

create or replace function private.is_site_admin()
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function private.is_site_admin() from public, anon;
grant execute on function private.is_site_admin() to authenticated, service_role;

-- 1. Notifications: your own only; the site admin manages all. Server functions still add them.
drop policy if exists "Allow all" on public.notifications;
create policy "Users read own notifications" on public.notifications for select to authenticated
  using (user_id = (select auth.uid())::text);
create policy "Users update own notifications" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())::text) with check (user_id = (select auth.uid())::text);
create policy "Users delete own notifications" on public.notifications for delete to authenticated
  using (user_id = (select auth.uid())::text);
create policy "Site admin manages notifications" on public.notifications for all to authenticated
  using ((select private.is_site_admin())) with check ((select private.is_site_admin()));
revoke all on public.notifications from anon;
revoke truncate, references, trigger on public.notifications from authenticated;

-- 4. Subscriptions: read your own only. The existing admin rules stay.
drop policy if exists "Allow public read" on public.subscriptions;
drop policy if exists "Allow authenticated read" on public.subscriptions;
create policy "Users read own subscription" on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid())::text);
revoke all on public.subscriptions from anon;
revoke truncate, references, trigger on public.subscriptions from authenticated;

-- 2. Shooter lookups need a sign-in.
revoke all on function public.get_multiple_shooter_profiles(text[]) from public, anon;
revoke all on function public.get_shooter_profile(text) from public, anon;
grant execute on function public.get_multiple_shooter_profiles(text[]) to authenticated, service_role;
grant execute on function public.get_shooter_profile(text) to authenticated, service_role;
alter function public.get_multiple_shooter_profiles(text[]) set search_path = pg_catalog, public;
alter function public.get_shooter_profile(text) set search_path = pg_catalog, public;

-- 3. A share link must belong to the account it opens, and nobody can store a row under another account's key.
--    One owner per link code, so an existing link cannot be shadowed by a copy.
alter table public.settings add constraint settings_link_owner check (
  key !~ '^(link|ledger)_' or (value ->> 'u') is not distinct from user_id);
alter table public.settings add constraint settings_key_owner check (
  key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_' or left(key, 36) = user_id);
create unique index settings_link_code_once on public.settings (key) where key ~ '^(link|ledger)_';
