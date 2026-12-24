-- Team invitations, custom pipelines and work notifications for the Enterprise workspace.
-- Safe to run more than once. Nothing is deleted and no existing row changes.
do $$ begin
  if to_regclass('public.enterprise_quotes') is null or to_regclass('public.enterprise_notifications') is null or to_regclass('public.enterprise_events') is null then
    raise exception 'Apply the earlier Enterprise updates first.';
  end if;
end $$;

-- 1. A studio can name its own pipelines, not only photo, video, film, album and general.
alter table public.enterprise_pipeline_stages drop constraint if exists enterprise_pipeline_stages_pipeline_type_check;
alter table public.enterprise_pipeline_stages add constraint enterprise_pipeline_stages_pipeline_type_check
  check (length(btrim(pipeline_type)) between 1 and 40);

-- 2. Editors can see the stages their work moves through (changing them stays with owner, admin and manager).
drop policy if exists enterprise_pipeline_stages_editor_read on public.enterprise_pipeline_stages;
create policy enterprise_pipeline_stages_editor_read on public.enterprise_pipeline_stages for select to authenticated
  using (private.enterprise_has_workspace_role(workspace_id, array['editor']));

-- 3. Shoot names and dates for people doing the editing. Fees, notes and client details are left out on purpose.
create or replace function public.enterprise_work_shoots(p_workspace_id uuid)
returns table (id uuid, title text, event_type text, event_date date, end_date date, location text, status text)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not private.enterprise_has_workspace_role(p_workspace_id, array['owner','admin','manager','editor']) then raise exception 'not allowed'; end if;
  return query select e.id, e.title::text, e.event_type::text, e.event_date::date, e.end_date::date, e.location::text, e.status::text
    from public.enterprise_events e
    where e.workspace_id = p_workspace_id
      and exists (select 1 from public.enterprise_production_tasks t where t.workspace_id = e.workspace_id and t.shoot_id = e.id::text);
end $$;
revoke all on function public.enterprise_work_shoots(uuid) from public, anon;
grant execute on function public.enterprise_work_shoots(uuid) to authenticated;

-- 4. Invitations. A person joins only by saying yes, and only with the confirmed email address that was invited.
create or replace function private.enterprise_confirmed_email() returns text
language sql stable security definer set search_path = pg_catalog, public as $$
  select lower(u.email) from auth.users u where u.id = (select auth.uid()) and u.email_confirmed_at is not null;
$$;
revoke all on function private.enterprise_confirmed_email() from public, anon, authenticated;

create or replace function public.enterprise_my_invites()
returns table (id uuid, workspace_id uuid, workspace text, role text)
language sql stable security definer set search_path = pg_catalog, public as $$
  select m.id, m.workspace_id, w.name::text, m.role
  from public.enterprise_workspace_members m join public.enterprise_workspaces w on w.id = m.workspace_id
  where m.status = 'invited' and lower(m.email) = private.enterprise_confirmed_email()
  order by m.created_at;
$$;
revoke all on function public.enterprise_my_invites() from public, anon;
grant execute on function public.enterprise_my_invites() to authenticated;

create or replace function public.enterprise_respond_invite(p_member_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare m public.enterprise_workspace_members; me text := (select auth.uid())::text;
begin
  select * into m from public.enterprise_workspace_members
    where id = p_member_id and status = 'invited' and lower(email) = private.enterprise_confirmed_email() for update;
  if me is null or not found then raise exception 'This invitation is no longer open.'; end if;
  if not coalesce(p_accept, false) then delete from public.enterprise_workspace_members where id = m.id; return; end if;
  if exists (select 1 from public.enterprise_workspace_members x where x.workspace_id = m.workspace_id and x.user_id = me) then
    raise exception 'You are already in this company.';
  end if;
  update public.enterprise_workspace_members set user_id = me, status = 'active', updated_at = now() where id = m.id;
  insert into public.enterprise_notifications (workspace_id, audience, kind, title, body, link, entity_type, entity_id)
  values (m.workspace_id, array['owner','admin'], 'team', coalesce(nullif(btrim(m.display_name), ''), m.email) || ' joined your team', 'As ' || m.role, 'team.html', 'member', m.id);
end $$;
revoke all on function public.enterprise_respond_invite(uuid, boolean) from public, anon;
grant execute on function public.enterprise_respond_invite(uuid, boolean) to authenticated;

-- 5. Tell people when something needs them: work given to them, a lead given to them, a quotation opened by the client.
create or replace function private.enterprise_task_assigned() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.assigned_to is null or new.assigned_to = coalesce((select auth.uid())::text, '') then return new; end if;
  if tg_op = 'UPDATE' and new.assigned_to is not distinct from old.assigned_to then return new; end if;
  insert into public.enterprise_notifications (workspace_id, user_id, audience, kind, title, body, link, entity_type, entity_id)
  values (new.workspace_id, new.assigned_to, array['owner','admin','manager','editor'], 'task', 'New work for you: ' || new.title,
    case when new.due_date is not null then 'Due ' || to_char(new.due_date, 'DD Mon YYYY') end, 'pipelines.html?task=' || new.id, 'task', new.id);
  return new;
end $$;
drop trigger if exists enterprise_task_assigned on public.enterprise_production_tasks;
create trigger enterprise_task_assigned after insert or update of assigned_to on public.enterprise_production_tasks
  for each row execute function private.enterprise_task_assigned();

create or replace function private.enterprise_lead_assigned() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.assigned_to is null or new.assigned_to::text = coalesce((select auth.uid())::text, '') then return new; end if;
  if tg_op = 'UPDATE' and new.assigned_to is not distinct from old.assigned_to then return new; end if;
  insert into public.enterprise_notifications (workspace_id, user_id, audience, kind, title, body, link, entity_type, entity_id)
  values (new.workspace_id, new.assigned_to::text, array['owner','admin','manager','finance'], 'lead', 'Lead given to you: ' || coalesce(new.contact_name, 'New lead'),
    new.event_type, 'leads.html?id=' || new.id, 'lead', new.id);
  return new;
end $$;
drop trigger if exists enterprise_lead_assigned on public.enterprise_leads;
create trigger enterprise_lead_assigned after insert or update of assigned_to on public.enterprise_leads
  for each row execute function private.enterprise_lead_assigned();

create or replace function private.enterprise_quote_viewed() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.status = 'viewed' and old.status = 'sent' then
    insert into public.enterprise_notifications (workspace_id, kind, title, body, link, entity_type, entity_id)
    values (new.workspace_id, 'quote', 'Your client opened the quotation', new.title, 'quote.html?id=' || new.id, 'quote', new.id);
  end if;
  return new;
end $$;
drop trigger if exists enterprise_quote_viewed on public.enterprise_quotes;
create trigger enterprise_quote_viewed after update of status on public.enterprise_quotes
  for each row execute function private.enterprise_quote_viewed();

-- 6. Crew send expenses for approval; only people who handle money can record one as already approved.
drop policy if exists enterprise_expenses_self_insert on public.enterprise_shoot_expenses;
create policy enterprise_expenses_self_insert on public.enterprise_shoot_expenses for insert to authenticated
  with check (submitted_by = (select auth.uid())::text and (
    private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager','finance'])
    or (status = 'submitted' and private.enterprise_has_workspace_role(workspace_id, array['shooter','crew']))));
