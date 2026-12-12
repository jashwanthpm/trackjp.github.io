-- Sakkhi Enterprise: Shoots and crew. A shared table of shoots, crew availability, conflict-aware assignment,
-- payout steps and crew replies. Safe to run more than once. Needs foundation v2 (notifications).

do $$ begin
  if to_regclass('public.enterprise_crew') is null or to_regclass('public.enterprise_notifications') is null then
    raise exception 'Apply the earlier Enterprise migrations first.';
  end if;
end $$;

-- 1. Shoots ----------------------------------------------------------------------------------------------
create table if not exists public.enterprise_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  client_id uuid references public.enterprise_clients(id) on delete set null,
  lead_id uuid references public.enterprise_leads(id) on delete set null,
  title text not null check (length(btrim(title)) between 1 and 160),
  event_type text,
  status text not null default 'booked' check (status in ('booked', 'confirmed', 'shot', 'editing', 'delivered', 'cancelled')),
  event_date date not null,
  end_date date check (end_date is null or end_date >= event_date),
  start_time time,
  end_time time,
  location text,
  notes text,
  fee numeric(12,2) not null default 0 check (fee >= 0),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint enterprise_events_span check (end_date is null or end_date <= event_date + 30)
);
create index if not exists enterprise_events_ws_date_idx on public.enterprise_events (workspace_id, event_date);
alter table public.enterprise_events enable row level security;

-- The office sees every shoot (the table holds the booking fee). Crew use enterprise_my_shoots() below, which never shows money they should not see.
drop policy if exists enterprise_events_read on public.enterprise_events;
create policy enterprise_events_read on public.enterprise_events for select to authenticated
  using (private.enterprise_has_workspace_role(workspace_id, array['owner', 'admin', 'manager', 'finance']));
drop policy if exists enterprise_events_write on public.enterprise_events;
create policy enterprise_events_write on public.enterprise_events for all to authenticated
  using (private.enterprise_has_workspace_role(workspace_id, array['owner', 'admin', 'manager']))
  with check (private.enterprise_has_workspace_role(workspace_id, array['owner', 'admin', 'manager']));
grant select, insert, update, delete on public.enterprise_events to authenticated;

create or replace function private.enterprise_event_guard() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.client_id is not null and not exists (select 1 from public.enterprise_clients where id = new.client_id and workspace_id = new.workspace_id) then raise exception 'Client not found.'; end if;
  if new.lead_id is not null and not exists (select 1 from public.enterprise_leads where id = new.lead_id and workspace_id = new.workspace_id) then raise exception 'Lead not found.'; end if;
  new.title := btrim(new.title);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists enterprise_event_guard on public.enterprise_events;
create trigger enterprise_event_guard before insert or update on public.enterprise_events for each row execute function private.enterprise_event_guard();

-- Deleting a shoot clears its assignments; cancelling it tells the crew who were booked.
create or replace function private.enterprise_event_after() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if tg_op = 'DELETE' then
    delete from public.enterprise_shoot_assignments where workspace_id = old.workspace_id and shoot_id = old.id::text;
    return old;
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    insert into public.enterprise_notifications (workspace_id, user_id, audience, kind, title, body, link, entity_type, entity_id)
    select new.workspace_id, c.user_id, array['owner', 'admin', 'manager', 'finance', 'shooter', 'crew', 'editor'], 'assignment', 'Shoot cancelled: ' || new.title, to_char(new.event_date, 'DD Mon YYYY'), 'my-shoots.html', 'event', new.id
    from public.enterprise_shoot_assignments a join public.enterprise_crew c on c.id = a.crew_id
    where a.workspace_id = new.workspace_id and a.shoot_id = new.id::text and c.user_id is not null;
  end if;
  return new;
end $$;
drop trigger if exists enterprise_event_after_update on public.enterprise_events;
create trigger enterprise_event_after_update after update on public.enterprise_events for each row execute function private.enterprise_event_after();
drop trigger if exists enterprise_event_after_delete on public.enterprise_events;
create trigger enterprise_event_after_delete after delete on public.enterprise_events for each row execute function private.enterprise_event_after();

-- 2. Crew: skills, city, portfolio, and one crew card per login ------------------------------------------
alter table public.enterprise_crew add column if not exists skills text[] not null default '{}';
alter table public.enterprise_crew add column if not exists city text;
alter table public.enterprise_crew add column if not exists portfolio_url text;
create unique index if not exists enterprise_crew_ws_user_key on public.enterprise_crew (workspace_id, user_id) where user_id is not null;

create or replace function private.enterprise_crew_guard() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  new.name := btrim(coalesce(new.name, ''));
  if length(new.name) < 1 or length(new.name) > 120 then raise exception 'Please enter a name (up to 120 characters).'; end if;
  if coalesce(array_length(new.skills, 1), 0) > 12 then raise exception 'A crew member can have at most 12 skills.'; end if;
  if coalesce(new.portfolio_url, '') <> '' and new.portfolio_url !~ '^https://' then raise exception 'The portfolio link must start with https://'; end if;
  if coalesce(new.payout_rate, 0) < 0 then raise exception 'The payout rate cannot be negative.'; end if;
  if new.user_id is not null and not exists (select 1 from public.enterprise_workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.user_id and m.status = 'active') then
    raise exception 'That login is not part of your team.';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists enterprise_crew_guard on public.enterprise_crew;
create trigger enterprise_crew_guard before insert or update on public.enterprise_crew for each row execute function private.enterprise_crew_guard();

-- 3. Days a person is away ---------------------------------------------------------------------------------
create table if not exists public.enterprise_crew_unavailability (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  crew_id uuid not null references public.enterprise_crew(id) on delete cascade,
  from_date date not null,
  to_date date not null,
  reason text,
  created_by text not null,
  created_at timestamptz not null default now(),
  check (to_date >= from_date and to_date <= from_date + 366)
);
create index if not exists enterprise_crew_away_idx on public.enterprise_crew_unavailability (workspace_id, crew_id, from_date);
alter table public.enterprise_crew_unavailability enable row level security;

create or replace function private.enterprise_is_crew_self(p_crew_id uuid) returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.enterprise_crew where id = p_crew_id and user_id = (select auth.uid())::text and active)
$$;
drop policy if exists enterprise_away_read on public.enterprise_crew_unavailability;
create policy enterprise_away_read on public.enterprise_crew_unavailability for select to authenticated
  using (private.enterprise_has_workspace_role(workspace_id, array['owner', 'admin', 'manager', 'finance']) or private.enterprise_is_crew_self(crew_id));
drop policy if exists enterprise_away_write on public.enterprise_crew_unavailability;
create policy enterprise_away_write on public.enterprise_crew_unavailability for all to authenticated
  using (private.enterprise_has_workspace_role(workspace_id, array['owner', 'admin', 'manager']) or private.enterprise_is_crew_self(crew_id))
  with check (private.enterprise_has_workspace_role(workspace_id, array['owner', 'admin', 'manager']) or private.enterprise_is_crew_self(crew_id));
grant select, insert, update, delete on public.enterprise_crew_unavailability to authenticated;

create or replace function private.enterprise_away_guard() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not exists (select 1 from public.enterprise_crew where id = new.crew_id and workspace_id = new.workspace_id) then raise exception 'Crew member not found.'; end if;
  return new;
end $$;
drop trigger if exists enterprise_away_guard on public.enterprise_crew_unavailability;
create trigger enterprise_away_guard before insert or update on public.enterprise_crew_unavailability for each row execute function private.enterprise_away_guard();

-- 4. Assignments: the person's reply, when they were paid, and a check that the shoot is real -------------
alter table public.enterprise_shoot_assignments add column if not exists status text not null default 'invited' check (status in ('invited', 'confirmed', 'declined'));
alter table public.enterprise_shoot_assignments add column if not exists responded_at timestamptz;
alter table public.enterprise_shoot_assignments add column if not exists paid_at timestamptz;

create or replace function private.enterprise_assignment_guard() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare ev public.enterprise_events;
begin
  select * into ev from public.enterprise_events where id::text = new.shoot_id and workspace_id = new.workspace_id;
  if not found then raise exception 'Shoot not found.'; end if;
  if tg_op = 'INSERT' and ev.status = 'cancelled' then raise exception 'This shoot is cancelled.'; end if;
  if not exists (select 1 from public.enterprise_crew where id = new.crew_id and workspace_id = new.workspace_id) then raise exception 'Crew member not found.'; end if;
  if coalesce(new.payout_amount, 0) < 0 then raise exception 'The payout cannot be negative.'; end if;
  return new;
end $$;
drop trigger if exists enterprise_assignment_guard on public.enterprise_shoot_assignments;
create trigger enterprise_assignment_guard before insert or update on public.enterprise_shoot_assignments for each row execute function private.enterprise_assignment_guard();

-- 5. Who is already busy on those days? Returns a list of clashes (empty = free). ---------------------------
create or replace function private.enterprise_crew_conflicts(p_workspace_id uuid, p_crew_id uuid, p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare e public.enterprise_events; res jsonb := '[]'::jsonb; r record;
begin
  select * into e from public.enterprise_events where id = p_event_id and workspace_id = p_workspace_id;
  if not found then return res; end if;
  for r in select ev.id, ev.title, ev.event_date, ev.end_date, ev.start_time, ev.end_time
             from public.enterprise_shoot_assignments a join public.enterprise_events ev on ev.id::text = a.shoot_id and ev.workspace_id = a.workspace_id
            where a.workspace_id = p_workspace_id and a.crew_id = p_crew_id and a.status <> 'declined' and ev.status <> 'cancelled' and ev.id <> p_event_id
              and ev.event_date <= coalesce(e.end_date, e.event_date) and coalesce(ev.end_date, ev.event_date) >= e.event_date loop
    -- two single-day shoots whose times are known and do not overlap are fine
    if r.end_date is null and e.end_date is null and r.start_time is not null and r.end_time is not null and e.start_time is not null and e.end_time is not null
       and (r.end_time <= e.start_time or e.end_time <= r.start_time) then continue; end if;
    res := res || jsonb_build_array(jsonb_build_object('type', 'shoot', 'id', r.id, 'title', r.title, 'date', r.event_date, 'end_date', r.end_date));
  end loop;
  for r in select from_date, to_date, reason from public.enterprise_crew_unavailability
            where workspace_id = p_workspace_id and crew_id = p_crew_id and from_date <= coalesce(e.end_date, e.event_date) and to_date >= e.event_date loop
    res := res || jsonb_build_array(jsonb_build_object('type', 'away', 'from', r.from_date, 'to', r.to_date, 'reason', r.reason));
  end loop;
  return res;
end $$;

create or replace function public.enterprise_crew_conflicts(p_event_id uuid, p_crew_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare w uuid;
begin
  select workspace_id into w from public.enterprise_events where id = p_event_id;
  if w is null or auth.uid() is null or not private.enterprise_has_workspace_role(w, array['owner', 'admin', 'manager']) then raise exception 'not allowed'; end if;
  return private.enterprise_crew_conflicts(w, p_crew_id, p_event_id);
end $$;
revoke all on function public.enterprise_crew_conflicts(uuid, uuid) from public, anon;
grant execute on function public.enterprise_crew_conflicts(uuid, uuid) to authenticated;

-- 6. Book someone on a shoot. A clash is reported first; it is only booked anyway if you say so. --------------
create or replace function public.enterprise_assign_crew(p_event_id uuid, p_crew_id uuid, p_role text default null, p_payout numeric default null,
                                                         p_call_time timestamptz default null, p_notes text default null, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e public.enterprise_events; c public.enterprise_crew; clashes jsonb; new_id uuid;
begin
  select * into e from public.enterprise_events where id = p_event_id;
  if not found or auth.uid() is null or not private.enterprise_has_workspace_role(e.workspace_id, array['owner', 'admin', 'manager']) then raise exception 'not allowed'; end if;
  select * into c from public.enterprise_crew where id = p_crew_id and workspace_id = e.workspace_id;
  if not found then raise exception 'Crew member not found.'; end if;
  if not c.active then raise exception 'This person is marked as not active.'; end if;
  if e.status = 'cancelled' then raise exception 'This shoot is cancelled.'; end if;
  clashes := private.enterprise_crew_conflicts(e.workspace_id, c.id, e.id);
  if jsonb_array_length(clashes) > 0 and not coalesce(p_force, false) then return jsonb_build_object('ok', false, 'conflicts', clashes); end if;
  begin
    insert into public.enterprise_shoot_assignments (workspace_id, shoot_id, crew_id, assignment_role, call_time, payout_amount, notes, created_by)
    values (e.workspace_id, e.id::text, c.id, coalesce(nullif(btrim(p_role), ''), c.role), p_call_time, coalesce(p_payout, c.payout_rate, 0), nullif(btrim(coalesce(p_notes, '')), ''), auth.uid()::text)
    returning id into new_id;
  exception when unique_violation then raise exception 'Already booked on this shoot in that role.'; end;
  if c.user_id is not null then
    insert into public.enterprise_notifications (workspace_id, user_id, audience, kind, title, body, link, entity_type, entity_id)
    values (e.workspace_id, c.user_id, array['owner', 'admin', 'manager', 'finance', 'shooter', 'crew', 'editor'], 'assignment', 'You are booked: ' || e.title,
            to_char(e.event_date, 'DD Mon YYYY') || coalesce(' · ' || e.location, ''), 'my-shoots.html', 'event', e.id);
  end if;
  return jsonb_build_object('ok', true, 'id', new_id, 'conflicts', clashes);
end $$;
revoke all on function public.enterprise_assign_crew(uuid, uuid, text, numeric, timestamptz, text, boolean) from public, anon;
grant execute on function public.enterprise_assign_crew(uuid, uuid, text, numeric, timestamptz, text, boolean) to authenticated;

-- 7. Payout steps: pending -> approved -> paid, with the right people allowed at each step -----------------------
create or replace function public.enterprise_set_payout_status(p_assignment_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.enterprise_shoot_assignments; role_ok boolean; cname text; ev public.enterprise_events;
begin
  select * into a from public.enterprise_shoot_assignments where id = p_assignment_id;
  if not found or auth.uid() is null or not private.enterprise_has_workspace_role(a.workspace_id, array['owner', 'admin', 'manager', 'finance']) then raise exception 'not allowed'; end if;
  if p_status not in ('pending', 'approved', 'paid', 'cancelled') then raise exception 'Unknown payout status.'; end if;
  if a.payout_status = p_status then return; end if;
  role_ok := case
    when a.payout_status = 'paid' then private.enterprise_has_workspace_role(a.workspace_id, array['owner', 'admin']) and p_status = 'approved'
    when p_status = 'paid' then a.payout_status = 'approved' and private.enterprise_has_workspace_role(a.workspace_id, array['owner', 'admin', 'finance'])
    when p_status = 'cancelled' then private.enterprise_has_workspace_role(a.workspace_id, array['owner', 'admin', 'manager'])
    else true end;
  if a.payout_status = 'paid' and p_status <> 'approved' then raise exception 'A paid payout can only be reopened as approved.'; end if;
  if p_status = 'paid' and a.payout_status <> 'approved' then raise exception 'Approve the payout before marking it paid.'; end if;
  if not role_ok then raise exception 'You are not allowed to make that change.'; end if;
  update public.enterprise_shoot_assignments set payout_status = p_status, paid_at = case when p_status = 'paid' then now() else null end where id = a.id;
  if p_status = 'paid' then
    select * into ev from public.enterprise_events where id::text = a.shoot_id;
    insert into public.enterprise_notifications (workspace_id, user_id, audience, kind, title, body, link, entity_type, entity_id)
    select a.workspace_id, c.user_id, array['owner', 'admin', 'manager', 'finance', 'shooter', 'crew', 'editor'], 'assignment', 'Payout sent: ' || private.enterprise_inr(a.payout_amount), coalesce(ev.title, 'Shoot'), 'my-shoots.html', 'event', ev.id
    from public.enterprise_crew c where c.id = a.crew_id and c.user_id is not null;
  end if;
end $$;
revoke all on function public.enterprise_set_payout_status(uuid, text) from public, anon;
grant execute on function public.enterprise_set_payout_status(uuid, text) to authenticated;

-- 8. A crew member accepts or declines their own booking ---------------------------------------------------------
create or replace function public.enterprise_respond_assignment(p_assignment_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.enterprise_shoot_assignments; c public.enterprise_crew; ev public.enterprise_events;
begin
  if p_status not in ('confirmed', 'declined') then raise exception 'Reply with confirmed or declined.'; end if;
  select * into a from public.enterprise_shoot_assignments where id = p_assignment_id;
  if not found then raise exception 'not allowed'; end if;
  select * into c from public.enterprise_crew where id = a.crew_id;
  if auth.uid() is null or c.user_id is distinct from auth.uid()::text then raise exception 'not allowed'; end if;
  select * into ev from public.enterprise_events where id::text = a.shoot_id and workspace_id = a.workspace_id;
  if ev.status = 'cancelled' then raise exception 'This shoot is cancelled.'; end if;
  if a.payout_status = 'paid' then raise exception 'This booking has already been paid, so it cannot be changed.'; end if;
  update public.enterprise_shoot_assignments set status = p_status, responded_at = now(),
         payout_status = case when p_status = 'declined' then 'cancelled' when payout_status = 'cancelled' then 'pending' else payout_status end where id = a.id;
  insert into public.enterprise_notifications (workspace_id, kind, title, body, link, entity_type, entity_id)
  values (a.workspace_id, 'assignment', c.name || (case when p_status = 'confirmed' then ' confirmed ' else ' declined ' end) || ev.title, to_char(ev.event_date, 'DD Mon YYYY'), 'shoots.html?id=' || ev.id, 'event', ev.id);
end $$;
revoke all on function public.enterprise_respond_assignment(uuid, text) from public, anon;
grant execute on function public.enterprise_respond_assignment(uuid, text) to authenticated;

-- 9. Permissions that were missing or too wide ----------------------------------------------------------------
-- Finance pays crew, so finance can see the roster and the bookings.
drop policy if exists enterprise_crew_finance_read on public.enterprise_crew;
create policy enterprise_crew_finance_read on public.enterprise_crew for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['finance']));
drop policy if exists enterprise_assignments_finance_read on public.enterprise_shoot_assignments;
create policy enterprise_assignments_finance_read on public.enterprise_shoot_assignments for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['finance']));
-- A crew member sees their own crew card and their own bookings. The earlier rule showed every booking on a shared shoot,
-- including colleagues' payouts, so it is replaced.
drop policy if exists enterprise_crew_self_read on public.enterprise_crew;
create policy enterprise_crew_self_read on public.enterprise_crew for select to authenticated using (user_id = (select auth.uid())::text);
drop policy if exists enterprise_assignments_assigned_read on public.enterprise_shoot_assignments;
drop policy if exists enterprise_assignments_self_read on public.enterprise_shoot_assignments;
create policy enterprise_assignments_self_read on public.enterprise_shoot_assignments for select to authenticated using (private.enterprise_is_crew_self(crew_id));

-- 10. "My shoots" for a crew member: their bookings, the shoot's details and who else is on it. No fee, no client, no one else's pay.
create or replace function public.enterprise_my_shoots(p_workspace_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid text := auth.uid()::text;
begin
  if uid is null or not private.enterprise_has_workspace_role(p_workspace_id, null) then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_agg(x.j order by x.d, x.t) from (
    select ev.event_date as d, ev.start_time as t, jsonb_build_object(
      'assignment_id', a.id, 'status', a.status, 'role', a.assignment_role, 'call_time', a.call_time, 'payout', a.payout_amount, 'payout_status', a.payout_status, 'paid_at', a.paid_at, 'notes', a.notes,
      'event_id', ev.id, 'title', ev.title, 'event_type', ev.event_type, 'date', ev.event_date, 'end_date', ev.end_date, 'start_time', ev.start_time, 'end_time', ev.end_time, 'location', ev.location, 'event_status', ev.status,
      'team', coalesce((select jsonb_agg(jsonb_build_object('name', c2.name, 'role', a2.assignment_role, 'status', a2.status) order by c2.name)
                        from public.enterprise_shoot_assignments a2 join public.enterprise_crew c2 on c2.id = a2.crew_id
                       where a2.workspace_id = a.workspace_id and a2.shoot_id = a.shoot_id and a2.id <> a.id and a2.status <> 'declined'), '[]'::jsonb)) as j
      from public.enterprise_shoot_assignments a
      join public.enterprise_crew c on c.id = a.crew_id
      join public.enterprise_events ev on ev.id::text = a.shoot_id and ev.workspace_id = a.workspace_id
     where a.workspace_id = p_workspace_id and c.user_id = uid) x), '[]'::jsonb);
end $$;
revoke all on function public.enterprise_my_shoots(uuid) from public, anon;
grant execute on function public.enterprise_my_shoots(uuid) to authenticated;
