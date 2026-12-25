-- Client workflow, client tracking link, rate card, paid invoices that book their own shoots, and direct team access.
-- Safe to run more than once. Nothing is deleted; the pages that are live today keep working with it.
do $$ begin
  if to_regclass('public.enterprise_quotes') is null or to_regclass('public.enterprise_events') is null
     or to_regprocedure('public.enterprise_my_invites()') is null then
    raise exception 'Apply the earlier Enterprise updates first.';
  end if;
end $$;

-- 1. New columns ------------------------------------------------------------------------------------------
alter table public.enterprise_workspaces add column if not exists instagram text;
alter table public.enterprise_workspaces drop constraint if exists enterprise_workspaces_instagram_check;
alter table public.enterprise_workspaces add constraint enterprise_workspaces_instagram_check check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$');

alter table public.enterprise_crew drop constraint if exists enterprise_crew_employment_type_check;      -- companies may name their own
alter table public.enterprise_crew add constraint enterprise_crew_employment_type_check check (length(btrim(employment_type)) between 1 and 40);

alter table public.enterprise_events
  add column if not exists requirements jsonb not null default '{}'::jsonb;          -- {"Candid photo": 2}
alter table public.enterprise_shoot_assignments
  add column if not exists data_received_at timestamptz,                             -- this person's cards or files are in
  add column if not exists data_note text;
alter table public.enterprise_production_tasks
  add column if not exists delivery_link text;
alter table public.enterprise_production_tasks drop constraint if exists enterprise_production_tasks_delivery_link_check;
alter table public.enterprise_production_tasks add constraint enterprise_production_tasks_delivery_link_check
  check (delivery_link is null or (delivery_link ~ '^https://' and length(delivery_link) <= 500));
alter table public.enterprise_invoices
  add column if not exists events jsonb not null default '[]'::jsonb,                -- [{name, date, venue, crew}]
  add column if not exists schedule jsonb not null default '[]'::jsonb,              -- [{label, percent, due}]
  add column if not exists theme text not null default 'gold',
  add column if not exists shoots_made boolean not null default false;

-- 2. An amount above 10 crore typed into a form is a slip or a joke, not a budget ---------------------------
create or replace function private.enterprise_lead_budget() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if new.budget is null or new.budget < 0 or new.budget >= 100000000 then new.budget := 0; end if;
  return new;
end $$;
drop trigger if exists enterprise_lead_budget on public.enterprise_leads;
create trigger enterprise_lead_budget before insert or update of budget on public.enterprise_leads for each row execute function private.enterprise_lead_budget();
update public.enterprise_leads set budget = 0 where budget >= 100000000;

-- 3. Rate card and profit margin. Kept apart from the company profile, because shooters can read the profile. ---
create table if not exists public.enterprise_pricing (
  workspace_id uuid primary key references public.enterprise_workspaces(id) on delete cascade,
  rates jsonb not null default '[]'::jsonb check (jsonb_typeof(rates) = 'array' and jsonb_array_length(rates) <= 60 and pg_column_size(rates) <= 20000),
  margin numeric(6,2) not null default 0 check (margin between 0 and 900),
  updated_at timestamptz not null default now()
);
alter table public.enterprise_pricing enable row level security;
drop policy if exists enterprise_pricing_read on public.enterprise_pricing;
create policy enterprise_pricing_read on public.enterprise_pricing for select to authenticated
  using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager','finance']));
drop policy if exists enterprise_pricing_write on public.enterprise_pricing;
create policy enterprise_pricing_write on public.enterprise_pricing for all to authenticated
  using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager']))
  with check (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager']));
revoke all on public.enterprise_pricing from anon;
grant select, insert, update, delete on public.enterprise_pricing to authenticated;

-- 4. The client workflow: the company's own steps, and one job per client booking ----------------------------
create table if not exists public.enterprise_workflow_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  sort_order integer not null default 0,
  key text check (key in ('enquiry','lead','quote','invoice','approval','crew','data','work','done')),   -- a step with a key fills itself in
  client_visible boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists enterprise_workflow_stages_key on public.enterprise_workflow_stages (workspace_id, key) where key is not null;
create index if not exists enterprise_workflow_stages_ws_idx on public.enterprise_workflow_stages (workspace_id, sort_order);

create table if not exists public.enterprise_projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  title text not null default 'New job' check (length(btrim(title)) between 1 and 160),
  client_id uuid references public.enterprise_clients(id) on delete set null,
  lead_id uuid references public.enterprise_leads(id) on delete set null,
  stage_id uuid references public.enterprise_workflow_stages(id) on delete set null,
  auto_rank integer not null default 0,                                                -- the furthest step reached by itself
  state text not null default 'open' check (state in ('open','lost','archived')),
  share_token text not null default encode(gen_random_bytes(16), 'hex'),
  share_on boolean not null default true,
  show_team boolean not null default true,
  show_payment boolean not null default true,
  approved_at timestamptz,
  approved_by text,
  links jsonb not null default '[]'::jsonb,                                            -- [{label, url}]
  note text,                                                                           -- a message the client sees on the link
  viewed_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists enterprise_projects_share_token_key on public.enterprise_projects (share_token);
create unique index if not exists enterprise_projects_lead_key on public.enterprise_projects (lead_id) where lead_id is not null;
create index if not exists enterprise_projects_ws_idx on public.enterprise_projects (workspace_id, state, updated_at desc);

alter table public.enterprise_quotes add column if not exists project_id uuid references public.enterprise_projects(id) on delete set null;
alter table public.enterprise_invoices add column if not exists project_id uuid references public.enterprise_projects(id) on delete set null;
alter table public.enterprise_events add column if not exists project_id uuid references public.enterprise_projects(id) on delete set null;
create index if not exists enterprise_quotes_project_idx on public.enterprise_quotes (project_id);
create index if not exists enterprise_invoices_project_idx on public.enterprise_invoices (project_id);
create index if not exists enterprise_events_project_idx on public.enterprise_events (project_id);

do $$ declare t text; begin
  foreach t in array array['enterprise_workflow_stages','enterprise_projects'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array[''owner'',''admin'',''manager'',''finance'']))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to authenticated using (private.enterprise_has_workspace_role(workspace_id, array[''owner'',''admin'',''manager''])) with check (private.enterprise_has_workspace_role(workspace_id, array[''owner'',''admin'',''manager'']))', t || '_write', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

create or replace function private.enterprise_default_workflow(p_ws uuid) returns void
language sql security definer set search_path = pg_catalog, public as $$
  insert into public.enterprise_workflow_stages (workspace_id, name, sort_order, key, client_visible)
  select p_ws, x.name, x.n, x.key, x.vis from (values
    ('Enquiry', 1, 'enquiry', false), ('Lead', 2, 'lead', false), ('Quotation', 3, 'quote', true), ('Invoice', 4, 'invoice', true), ('Client approval', 5, 'approval', true),
    ('Shoot & team', 6, 'crew', true), ('Data collection', 7, 'data', true), ('Deliverables', 8, 'work', true), ('Done', 9, 'done', true)) as x(name, n, key, vis)
  where not exists (select 1 from public.enterprise_workflow_stages s where s.workspace_id = p_ws);
$$;
create or replace function private.enterprise_workspace_ready() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin perform private.enterprise_default_workflow(new.id); return new; end $$;
drop trigger if exists enterprise_workspace_ready on public.enterprise_workspaces;
create trigger enterprise_workspace_ready after insert on public.enterprise_workspaces for each row execute function private.enterprise_workspace_ready();
select private.enterprise_default_workflow(id) from public.enterprise_workspaces;

create or replace function private.enterprise_project_guard() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare l jsonb;
begin
  if tg_op = 'UPDATE' and new.workspace_id <> old.workspace_id then raise exception 'A job cannot move to another company.'; end if;
  if new.stage_id is not null and not exists (select 1 from public.enterprise_workflow_stages where id = new.stage_id and workspace_id = new.workspace_id) then raise exception 'Step not found.'; end if;
  if new.client_id is not null and not exists (select 1 from public.enterprise_clients where id = new.client_id and workspace_id = new.workspace_id) then raise exception 'Client not found.'; end if;
  if new.lead_id is not null and not exists (select 1 from public.enterprise_leads where id = new.lead_id and workspace_id = new.workspace_id) then raise exception 'Lead not found.'; end if;
  if jsonb_typeof(new.links) <> 'array' or jsonb_array_length(new.links) > 30 then raise exception 'A job can have at most 30 links.'; end if;
  for l in select * from jsonb_array_elements(new.links) loop
    if coalesce(l->>'url', '') !~ '^https://' or length(l->>'url') > 500 or length(coalesce(l->>'label', '')) > 80 then raise exception 'Every link must start with https://'; end if;
  end loop;
  if new.share_token !~ '^[0-9a-f]{32}$' then raise exception 'The link code is not valid.'; end if;
  new.note := left(new.note, 600);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists enterprise_project_guard on public.enterprise_projects;
create trigger enterprise_project_guard before insert or update on public.enterprise_projects for each row execute function private.enterprise_project_guard();

-- 5. Moving a job forward. The step is worked out from what has really happened; a step set by hand stays until the next real progress. ---
create or replace function private.enterprise_project_refresh(p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare p public.enterprise_projects; ls text; r int := 1; st public.enterprise_workflow_stages; cur int; n_ev int; n_shot int; n_del int; n_as int; n_data int; n_edit int; n_task int; n_done int;
  ranks text[] := array['enquiry','lead','quote','invoice','approval','crew','data','work','done'];
begin
  select * into p from public.enterprise_projects where id = p_id for update; if not found then return; end if;
  select status into ls from public.enterprise_leads where id = p.lead_id;
  if ls in ('contacted','qualified','quoted','won') then r := 2; end if;
  if ls in ('quoted','won') or exists (select 1 from public.enterprise_quotes q where q.project_id = p.id and q.status in ('sent','viewed','approved','converted')) then r := 3; end if;
  if ls = 'won' or exists (select 1 from public.enterprise_quotes q where q.project_id = p.id and q.status in ('approved','converted'))
     or exists (select 1 from public.enterprise_invoices i where i.project_id = p.id and i.status in ('issued','part_paid','paid','overdue')) then r := 4; end if;
  if exists (select 1 from public.enterprise_invoices i where i.project_id = p.id and i.amount_paid > 0 and i.status <> 'void') then r := 5; end if;
  if p.approved_at is not null then r := 6; end if;
  select count(*), count(*) filter (where status in ('shot','editing','delivered')), count(*) filter (where status in ('editing','delivered')), count(*) filter (where status = 'delivered')
    into n_ev, n_shot, n_edit, n_del from public.enterprise_events where project_id = p.id and status <> 'cancelled';
  select count(*), count(a.data_received_at) into n_as, n_data from public.enterprise_shoot_assignments a join public.enterprise_events e on e.id::text = a.shoot_id and e.workspace_id = a.workspace_id
    where e.project_id = p.id and e.status <> 'cancelled' and a.status <> 'declined';
  select count(*), count(*) filter (where t.status = 'complete') into n_task, n_done from public.enterprise_production_tasks t join public.enterprise_events e on e.id::text = t.shoot_id and e.workspace_id = t.workspace_id
    where e.project_id = p.id and e.status <> 'cancelled';
  if n_as > 0 then r := greatest(r, 6); end if;
  if n_ev > 0 and n_shot = n_ev then
    r := 7;
    if n_edit = n_ev or (n_as > 0 and n_data = n_as) then r := 8; end if;
    if n_del = n_ev or (r = 8 and n_task > 0 and n_done = n_task) then r := 9; end if;
  end if;
  if r <= p.auto_rank and p.stage_id is not null then return; end if;
  -- the company may have removed a step: use the closest one before it
  select s.* into st from public.enterprise_workflow_stages s where s.workspace_id = p.workspace_id and s.key is not null and array_position(ranks, s.key) <= r order by array_position(ranks, s.key) desc limit 1;
  if not found then select s.* into st from public.enterprise_workflow_stages s where s.workspace_id = p.workspace_id order by s.sort_order limit 1; end if;
  select sort_order into cur from public.enterprise_workflow_stages where id = p.stage_id;
  update public.enterprise_projects set auto_rank = greatest(auto_rank, r), stage_id = case when cur is null or st.sort_order > cur then st.id else stage_id end where id = p.id;
end $$;

create or replace function private.enterprise_job_title(p_kind text, p_name text) returns text language sql immutable as $$
  select left(coalesce(nullif(concat_ws(' · ', nullif(btrim(p_name), ''), nullif(btrim(p_kind), '')), ''), 'New job'), 160) $$;

create or replace function private.enterprise_lead_project() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare pid uuid; w text;
begin
  w := case when new.status = 'lost' then 'lost' else 'open' end;
  select id into pid from public.enterprise_projects where lead_id = new.id;
  if pid is null then
    insert into public.enterprise_projects (workspace_id, title, client_id, lead_id, state, created_by)
    values (new.workspace_id, private.enterprise_job_title(new.event_type, new.contact_name), new.client_id, new.id, w, new.created_by) returning id into pid;
  elsif tg_op = 'UPDATE' then
    update public.enterprise_projects set client_id = coalesce(new.client_id, client_id), state = case when new.status is distinct from old.status and state <> 'archived' then w else state end,
      title = case when title = private.enterprise_job_title(old.event_type, old.contact_name) then private.enterprise_job_title(new.event_type, new.contact_name) else title end where id = pid;
  end if;
  perform private.enterprise_project_refresh(pid);
  return null;
end $$;
drop trigger if exists enterprise_lead_project on public.enterprise_leads;
create trigger enterprise_lead_project after insert or update of status, client_id, contact_name, event_type on public.enterprise_leads for each row execute function private.enterprise_lead_project();

-- A quotation, invoice or shoot joins the job it belongs to, or starts one.
create or replace function private.enterprise_join_project() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare pid uuid := new.project_id; j jsonb := to_jsonb(new); cname text; kind text; lid uuid;
begin
  if pid is not null then
    if not exists (select 1 from public.enterprise_projects where id = pid and workspace_id = new.workspace_id) then raise exception 'Job not found.'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then return new; end if;
  if tg_table_name = 'enterprise_quotes' then
    select project_id into pid from public.enterprise_quotes where id = (j->>'parent_id')::uuid and workspace_id = new.workspace_id;
    lid := (j->>'lead_id')::uuid; kind := j#>>'{data,events,0,name}'; cname := j#>>'{data,name}';
  elsif tg_table_name = 'enterprise_invoices' then
    select project_id into pid from public.enterprise_quotes where id = (j->>'quote_id')::uuid and workspace_id = new.workspace_id;
    if pid is null then select project_id into pid from public.enterprise_events where id::text = j->>'shoot_id' and workspace_id = new.workspace_id; end if;
    kind := coalesce(j#>>'{events,0,name}', j->>'invoice_number');
  else
    lid := (j->>'lead_id')::uuid; kind := j->>'title';
  end if;
  if pid is null and lid is not null then select id into pid from public.enterprise_projects where lead_id = lid and workspace_id = new.workspace_id; end if;
  if pid is null then
    if new.client_id is not null then select name into cname from public.enterprise_clients where id = new.client_id and workspace_id = new.workspace_id; end if;
    insert into public.enterprise_projects (workspace_id, title, client_id, created_by)
    values (new.workspace_id, private.enterprise_job_title(kind, cname), (select id from public.enterprise_clients where id = new.client_id and workspace_id = new.workspace_id), new.created_by) returning id into pid;
  end if;
  new.project_id := pid;
  return new;
end $$;

create or replace function private.enterprise_after_link() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if tg_op <> 'DELETE' and new.project_id is not null then
    if new.client_id is not null then update public.enterprise_projects set client_id = new.client_id where id = new.project_id and client_id is null; end if;
    perform private.enterprise_project_refresh(new.project_id);
  end if;
  -- a job that only existed because of a deleted draft goes with it
  if tg_op <> 'INSERT' and old.project_id is not null and (tg_op = 'DELETE' or old.project_id is distinct from new.project_id) then
    delete from public.enterprise_projects p where p.id = old.project_id and p.lead_id is null and p.approved_at is null and p.links = '[]'::jsonb
      and not exists (select 1 from public.enterprise_quotes where project_id = p.id) and not exists (select 1 from public.enterprise_invoices where project_id = p.id) and not exists (select 1 from public.enterprise_events where project_id = p.id);
  end if;
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['enterprise_quotes','enterprise_invoices','enterprise_events'] loop
    execute format('drop trigger if exists enterprise_join_project on public.%I', t);
    execute format('create trigger enterprise_join_project before insert or update of project_id on public.%I for each row execute function private.enterprise_join_project()', t);
    execute format('drop trigger if exists enterprise_job_after on public.%I', t);
    execute format('create trigger enterprise_job_after after insert or update or delete on public.%I for each row execute function private.enterprise_after_link()', t);
  end loop;
end $$;

create or replace function private.enterprise_shoot_child_after() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare sid text := case when tg_op = 'DELETE' then old.shoot_id else new.shoot_id end; ws uuid := case when tg_op = 'DELETE' then old.workspace_id else new.workspace_id end; pid uuid;
begin
  select project_id into pid from public.enterprise_events where id::text = sid and workspace_id = ws;
  if pid is not null then perform private.enterprise_project_refresh(pid); end if;
  return null;
end $$;
drop trigger if exists enterprise_job_after on public.enterprise_shoot_assignments;
create trigger enterprise_job_after after insert or update or delete on public.enterprise_shoot_assignments for each row execute function private.enterprise_shoot_child_after();
drop trigger if exists enterprise_job_after on public.enterprise_production_tasks;
create trigger enterprise_job_after after insert or update or delete on public.enterprise_production_tasks for each row execute function private.enterprise_shoot_child_after();
create or replace function private.enterprise_project_after() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin perform private.enterprise_project_refresh(new.id); return null; end $$;
drop trigger if exists enterprise_project_after on public.enterprise_projects;
create trigger enterprise_project_after after insert or update of approved_at on public.enterprise_projects for each row execute function private.enterprise_project_after();

-- 6. Invoices: check the new details, and book the shoots once the client has paid something ------------------
create or replace function private.enterprise_invoice_details() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare e jsonb; tot numeric := 0;
begin
  if new.events is null or jsonb_typeof(new.events) <> 'array' then new.events := '[]'::jsonb; end if;
  if new.schedule is null or jsonb_typeof(new.schedule) <> 'array' then new.schedule := '[]'::jsonb; end if;
  if jsonb_array_length(new.events) > 20 or jsonb_array_length(new.schedule) > 12 or length(new.events::text) > 20000 or length(new.schedule::text) > 6000 then raise exception 'This invoice has too many events or payment steps.'; end if;
  for e in select * from jsonb_array_elements(new.schedule) loop
    begin tot := tot + coalesce(nullif(e->>'percent', '')::numeric, 0); exception when others then raise exception 'The payment plan is not valid.'; end;
    if coalesce(nullif(e->>'percent', '')::numeric, 0) < 0 then raise exception 'The payment plan is not valid.'; end if;
  end loop;
  if tot > 100 then raise exception 'The payment plan adds up to more than 100%%.'; end if;
  if new.theme is null or new.theme not in ('gold','rose','emerald','sky') then new.theme := 'gold'; end if;
  return new;
end $$;
drop trigger if exists enterprise_invoice_details on public.enterprise_invoices;
create trigger enterprise_invoice_details before insert or update of events, schedule, theme on public.enterprise_invoices for each row execute function private.enterprise_invoice_details();

create or replace function private.enterprise_book_paid_invoice(p_invoice uuid) returns integer
language plpgsql security definer set search_path = pg_catalog, public as $$
declare i public.enterprise_invoices; evs jsonb; e jsonb; d date; made uuid[] := '{}'; nid uuid; cname text; lid uuid; need jsonb; people int; uid text; total_n int;
begin
  select * into i from public.enterprise_invoices where id = p_invoice for update;
  if not found or i.shoots_made or i.amount_paid <= 0 or i.status not in ('part_paid','paid') then return 0; end if;
  uid := coalesce((select auth.uid())::text, i.created_by);
  select name into cname from public.enterprise_clients where id = i.client_id;
  select lead_id into lid from public.enterprise_projects where id = i.project_id;
  evs := i.events;
  if jsonb_array_length(evs) = 0 then select case when jsonb_typeof(q.data->'events') = 'array' then q.data->'events' end into evs from public.enterprise_quotes q where q.id = i.quote_id and q.workspace_id = i.workspace_id; end if;
  if evs is null or not exists (select 1 from jsonb_array_elements(evs) x where coalesce(x->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$') then
    select jsonb_build_array(jsonb_build_object('name', l.event_type, 'date', l.event_date, 'venue', l.location)) into evs from public.enterprise_leads l where l.id = lid and l.event_date is not null;
  end if;
  if evs is null then return 0; end if;
  select count(*) into total_n from jsonb_array_elements(evs) x where coalesce(x->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$';
  if total_n = 0 then return 0; end if;
  for e in select * from jsonb_array_elements(evs) limit 20 loop
    begin d := nullif(e->>'date', '')::date; exception when others then d := null; end;
    continue when d is null;
    -- already booked by hand for that day: leave it alone
    continue when exists (select 1 from public.enterprise_events x where x.workspace_id = i.workspace_id and x.project_id = i.project_id and x.status <> 'cancelled' and d between x.event_date and coalesce(x.end_date, x.event_date) and not (x.id = any (made)));
    select coalesce(jsonb_object_agg(left(k, 60), least(50, v::int)), '{}'::jsonb), coalesce(sum(least(50, v::int)), 0)::int into need, people
      from jsonb_each_text(case when jsonb_typeof(e->'crew') = 'object' then e->'crew' else '{}'::jsonb end) c(k, v) where v ~ '^\d{1,2}$' and v::int > 0;
    insert into public.enterprise_events (workspace_id, project_id, client_id, lead_id, title, event_type, event_date, location, fee, crew_needed, requirements, notes, created_by)
    values (i.workspace_id, i.project_id, i.client_id, lid, private.enterprise_job_title(e->>'name', cname), left(nullif(btrim(coalesce(e->>'name', '')), ''), 60), d, left(nullif(btrim(coalesce(e->>'venue', '')), ''), 200),
            round(i.total / total_n, 2), case when people > 0 then least(50, people) else 2 end, need, 'Booked from ' || i.invoice_number, uid) returning id into nid;
    made := made || nid;
  end loop;
  update public.enterprise_invoices set shoots_made = true, shoot_id = coalesce(shoot_id, made[1]::text) where id = i.id;
  if cardinality(made) > 0 then
    insert into public.enterprise_notifications (workspace_id, kind, title, body, link, entity_type, entity_id)
    values (i.workspace_id, 'assignment', case when cardinality(made) = 1 then 'Shoot booked' else cardinality(made) || ' shoots booked' end || coalesce(' for ' || cname, ''), 'From ' || i.invoice_number || '. Now add the team.',
            case when cardinality(made) = 1 then 'shoots.html?id=' || made[1] else 'shoots.html' end, 'event', made[1]);
  end if;
  return cardinality(made);
end $$;
create or replace function private.enterprise_invoice_paid() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not new.shoots_made and new.amount_paid > 0 and new.status in ('part_paid','paid') then perform private.enterprise_book_paid_invoice(new.id); end if;
  return null;
end $$;
drop trigger if exists enterprise_invoice_paid on public.enterprise_invoices;
create trigger enterprise_invoice_paid after insert or update on public.enterprise_invoices for each row execute function private.enterprise_invoice_paid();

-- 7. What a client sees on their tracking link, and their approval -------------------------------------------------
create or replace function public.enterprise_get_tracking(p_token text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare p public.enterprise_projects; w public.enterprise_workspaces; cur int;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into p from public.enterprise_projects where share_token = p_token and share_on and state = 'open';
  if not found then return null; end if;
  if p.viewed_at is null or p.viewed_at < now() - interval '5 minutes' then update public.enterprise_projects set viewed_at = now() where id = p.id; end if;
  select * into w from public.enterprise_workspaces where id = p.workspace_id;
  select sort_order into cur from public.enterprise_workflow_stages where id = p.stage_id;
  return jsonb_build_object(
    'title', p.title, 'client', coalesce((select name from public.enterprise_clients where id = p.client_id), (select contact_name from public.enterprise_leads where id = p.lead_id)),
    'note', p.note, 'approved_at', p.approved_at, 'approved_by', p.approved_by,
    'can_approve', p.approved_at is null and exists (select 1 from public.enterprise_invoices i where i.project_id = p.id and i.status in ('issued','part_paid','paid','overdue')),
    'studio', jsonb_build_object('name', w.name, 'logo', w.logo_url, 'phone', w.phone, 'email', w.email, 'instagram', w.instagram, 'currency', w.currency),
    'stages', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'key', s.key, 'state', case when s.sort_order < coalesce(cur, 0) or (s.sort_order = cur and s.key = 'done') then 'done' when s.sort_order = cur then 'now' else 'next' end) order by s.sort_order)
                        from public.enterprise_workflow_stages s where s.workspace_id = p.workspace_id and s.client_visible), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('title', coalesce(nullif(e.event_type, ''), e.title), 'date', e.event_date, 'end_date', e.end_date, 'start_time', e.start_time, 'location', e.location, 'status', e.status,
                          'team', case when p.show_team then coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'role', a.assignment_role, 'confirmed', a.status = 'confirmed') order by a.created_at)
                                    from public.enterprise_shoot_assignments a join public.enterprise_crew c on c.id = a.crew_id where a.shoot_id = e.id::text and a.workspace_id = e.workspace_id and a.status <> 'declined'), '[]'::jsonb) end) order by e.event_date, e.start_time)
                        from public.enterprise_events e where e.project_id = p.id and e.workspace_id = p.workspace_id and e.status <> 'cancelled'), '[]'::jsonb),
    'payment', case when p.show_payment then (select jsonb_build_object('total', coalesce(sum(i.total), 0), 'paid', coalesce(sum(i.amount_paid), 0),
                          'invoices', coalesce(jsonb_agg(jsonb_build_object('number', i.invoice_number, 'total', i.total, 'paid', i.amount_paid, 'due_date', i.due_date, 'status', i.status, 'token', i.share_token) order by i.created_at), '[]'::jsonb))
                        from public.enterprise_invoices i where i.project_id = p.id and i.workspace_id = p.workspace_id and i.status in ('issued','part_paid','paid','overdue')) end,
    'deliverables', coalesce((select jsonb_agg(jsonb_build_object('title', t.title, 'status', t.status, 'due_date', t.due_date, 'link', t.delivery_link, 'stage', (select s.name from public.enterprise_pipeline_stages s where s.id = t.stage_id)) order by t.created_at)
                        from public.enterprise_production_tasks t join public.enterprise_events e on e.id::text = t.shoot_id and e.workspace_id = t.workspace_id where e.project_id = p.id and e.status <> 'cancelled'), '[]'::jsonb),
    'links', p.links);
end $$;
revoke all on function public.enterprise_get_tracking(text) from public;
grant execute on function public.enterprise_get_tracking(text) to anon, authenticated;

create or replace function public.enterprise_client_approve(p_token text, p_name text) returns timestamptz
language plpgsql security definer set search_path = pg_catalog, public as $$
declare p public.enterprise_projects; nm text := left(btrim(coalesce(p_name, '')), 80);
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32}$' then raise exception 'This link is not valid.'; end if;
  select * into p from public.enterprise_projects where share_token = p_token and share_on and state = 'open' for update;
  if not found then raise exception 'This link is not valid.'; end if;
  if p.approved_at is not null then return p.approved_at; end if;
  if length(nm) < 2 then raise exception 'Please type your name to approve.'; end if;
  if not exists (select 1 from public.enterprise_invoices i where i.project_id = p.id and i.status in ('issued','part_paid','paid','overdue')) then raise exception 'There is nothing to approve yet.'; end if;
  update public.enterprise_projects set approved_at = now(), approved_by = nm where id = p.id;
  insert into public.enterprise_notifications (workspace_id, kind, title, body, link, entity_type, entity_id)
  values (p.workspace_id, 'quote', nm || ' approved the booking', p.title, 'workflow.html?id=' || p.id, 'project', p.id);
  return now();
end $$;
revoke all on function public.enterprise_client_approve(text, text) from public;
grant execute on function public.enterprise_client_approve(text, text) to anon, authenticated;

-- 8. The quotation, invoice and enquiry links also carry the company's Instagram ------------------------------------
create or replace function public.enterprise_get_quote(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.enterprise_quotes; w public.enterprise_workspaces; latest text;
begin
  if length(coalesce(p_token, '')) <> 32 then return null; end if;
  select * into q from public.enterprise_quotes where token = p_token and data is not null;
  if not found then return null; end if;
  if q.status = 'sent' then update public.enterprise_quotes set status = 'viewed', viewed_at = now() where id = q.id; q.status := 'viewed'; end if;
  select * into w from public.enterprise_workspaces where id = q.workspace_id;
  select t.token into latest from public.enterprise_quotes t where t.workspace_id = q.workspace_id and t.thread_id = q.thread_id and t.data is not null order by t.version desc limit 1;
  return jsonb_build_object('quote', q.data, 'version', q.version, 'status', q.status, 'latest_token', latest,
    'studio', jsonb_build_object('name', w.name, 'logo', w.logo_url, 'phone', w.phone, 'email', w.email, 'address', w.address, 'currency', w.currency, 'instagram', w.instagram));
end $$;

create or replace function public.enterprise_get_public_invoice(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i public.enterprise_invoices; w public.enterprise_workspaces; c public.enterprise_clients;
begin
  select * into i from public.enterprise_invoices where share_token = p_token and status <> 'draft';
  if not found then return null; end if;
  select * into w from public.enterprise_workspaces where id = i.workspace_id;
  select * into c from public.enterprise_clients where id = i.client_id;
  return jsonb_build_object(
    'invoice', jsonb_build_object('number', i.invoice_number, 'status', i.status, 'issued_at', i.issued_at, 'due_date', i.due_date, 'items', i.items,
      'subtotal', i.subtotal, 'discount', i.discount, 'tax_rate', i.tax_rate, 'tax', i.tax, 'total', i.total, 'amount_paid', i.amount_paid, 'terms', i.terms, 'notes', i.notes,
      'events', i.events, 'schedule', i.schedule, 'theme', i.theme),
    'studio', jsonb_build_object('name', w.name, 'phone', w.phone, 'email', w.email, 'address', w.address, 'gstin', w.gstin, 'logo', w.logo_url, 'currency', w.currency, 'bank', w.bank_details, 'instagram', w.instagram),
    'client', case when c.id is null then null else jsonb_build_object('name', c.name, 'contact', c.contact_name, 'address', c.address, 'gstin', c.gstin) end,
    'quote_token', (select q.token from public.enterprise_quotes q where q.id = i.quote_id and q.data is not null),
    'quote', (select q.data - 'bank' - 'phone' from public.enterprise_quotes q where q.id = i.quote_id and q.data is not null),
    'track_token', (select p.share_token from public.enterprise_projects p where p.id = i.project_id and p.share_on and p.state = 'open'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('amount', p.amount, 'paid_at', p.paid_at, 'method', p.method) order by p.paid_at)
                          from public.enterprise_invoice_payments p where p.invoice_id = i.id), '[]'::jsonb));
end $$;

create or replace function public.enterprise_get_public_form(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.enterprise_inquiry_forms; w public.enterprise_workspaces; k text := lower(btrim(coalesce(p_token, '')));
begin
  select * into f from public.enterprise_inquiry_forms where is_active and (token = btrim(coalesce(p_token, '')) or lower(slug) = k) limit 1;
  if not found then return null; end if;
  select * into w from public.enterprise_workspaces where id = f.workspace_id;
  return jsonb_build_object('studio', w.name, 'phone', w.phone, 'logo', w.logo_url, 'instagram', w.instagram, 'slug', f.slug, 'title', f.title, 'intro', f.intro,
    'event_types', to_jsonb(f.event_types), 'ask_date', f.ask_date, 'ask_location', f.ask_location, 'ask_budget', f.ask_budget,
    'success_message', f.success_message, 'config', f.config);
end $$;

-- 9. Team: someone who already has a Sakkhi login is in straight away, with the role the company chose ----------------
-- Anyone added this way is told, and can leave again. People without a login still get the invitation when they first sign in.
create or replace function private.enterprise_member_match() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare u uuid;
begin
  new.email := lower(btrim(new.email));
  if new.status = 'invited' and new.user_id is null then
    select id into u from auth.users where lower(email) = new.email and email_confirmed_at is not null limit 1;
    if u is not null and not exists (select 1 from public.enterprise_workspace_members where workspace_id = new.workspace_id and user_id = u::text) then
      new.user_id := u::text; new.status := 'active';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists enterprise_member_match on public.enterprise_workspace_members;
create trigger enterprise_member_match before insert on public.enterprise_workspace_members for each row execute function private.enterprise_member_match();

create or replace function private.enterprise_member_joined() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.status <> 'active' or new.user_id is null then return null; end if;
  if tg_op = 'UPDATE' and old.status = 'active' and old.user_id is not distinct from new.user_id then return null; end if;
  if not exists (select 1 from public.enterprise_crew where workspace_id = new.workspace_id and user_id = new.user_id) then
    update public.enterprise_crew set user_id = new.user_id where id = (select id from public.enterprise_crew where workspace_id = new.workspace_id and user_id is null and lower(email) = lower(new.email) order by active desc, created_at limit 1);
    if not found and new.role in ('shooter','crew') then
      insert into public.enterprise_crew (workspace_id, user_id, name, email, role) values (new.workspace_id, new.user_id, left(coalesce(nullif(btrim(new.display_name), ''), split_part(new.email, '@', 1)), 120), new.email, new.role);
    end if;
  end if;
  if (select auth.uid()) is not null and new.user_id <> (select auth.uid())::text then
    insert into public.enterprise_notifications (workspace_id, user_id, audience, kind, title, body, link, entity_type, entity_id)
    values (new.workspace_id, new.user_id, array['owner','admin','manager','finance','shooter','crew','editor'], 'team', 'You are now part of ' || (select name from public.enterprise_workspaces where id = new.workspace_id),
      'Added as ' || new.role || '. You can leave from My account.', 'account.html?tab=me', 'member', new.id);
  end if;
  return null;
end $$;
drop trigger if exists enterprise_member_joined on public.enterprise_workspace_members;
create trigger enterprise_member_joined after insert or update of status, user_id on public.enterprise_workspace_members for each row execute function private.enterprise_member_joined();

-- Adding a shooter whose email is already on the team connects the two.
create or replace function private.enterprise_crew_autolink() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.user_id is null and coalesce(new.email, '') <> '' and (tg_op = 'INSERT' or new.email is distinct from old.email) then
    select m.user_id into new.user_id from public.enterprise_workspace_members m
      where m.workspace_id = new.workspace_id and m.status = 'active' and m.user_id is not null and lower(m.email) = lower(btrim(new.email))
        and not exists (select 1 from public.enterprise_crew c where c.workspace_id = m.workspace_id and c.user_id = m.user_id and c.id <> new.id) limit 1;
  end if;
  return new;
end $$;
drop trigger if exists enterprise_crew_autolink on public.enterprise_crew;
create trigger enterprise_crew_autolink before insert or update on public.enterprise_crew for each row execute function private.enterprise_crew_autolink();

create or replace function public.enterprise_leave_company(p_workspace_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare me text := (select auth.uid())::text; m public.enterprise_workspace_members;
begin
  select * into m from public.enterprise_workspace_members where workspace_id = p_workspace_id and user_id = me for update;
  if me is null or not found then raise exception 'You are not part of this company.'; end if;
  if m.role = 'owner' then raise exception 'The owner cannot leave the company.'; end if;
  update public.enterprise_crew set user_id = null where workspace_id = p_workspace_id and user_id = me;
  delete from public.enterprise_workspace_members where id = m.id;
  insert into public.enterprise_notifications (workspace_id, audience, kind, title, body, link, entity_type)
  values (p_workspace_id, array['owner','admin'], 'team', coalesce(nullif(btrim(m.display_name), ''), m.email) || ' left your team', 'Was ' || m.role, 'team.html', 'member');
end $$;
revoke all on function public.enterprise_leave_company(uuid) from public, anon;
grant execute on function public.enterprise_leave_company(uuid) to authenticated;

-- 10. Bring in what already exists --------------------------------------------------------------------------------
do $$ declare r record; pid uuid; begin
  insert into public.enterprise_projects (workspace_id, title, client_id, lead_id, state, created_by, created_at)
  select l.workspace_id, private.enterprise_job_title(l.event_type, l.contact_name), l.client_id, l.id, case when l.status = 'lost' then 'lost' else 'open' end, l.created_by, l.created_at
  from public.enterprise_leads l where not exists (select 1 from public.enterprise_projects p where p.lead_id = l.id);
  for r in select q.id, q.lead_id, q.thread_id, q.workspace_id, q.client_id, q.created_by, q.title from public.enterprise_quotes q where q.project_id is null order by q.version loop
    select coalesce((select p.id from public.enterprise_projects p where p.lead_id = r.lead_id), (select x.project_id from public.enterprise_quotes x where x.thread_id = r.thread_id and x.project_id is not null limit 1)) into pid;
    if pid is null then insert into public.enterprise_projects (workspace_id, title, client_id, created_by) values (r.workspace_id, private.enterprise_job_title(r.title, null), r.client_id, r.created_by) returning id into pid; end if;
    update public.enterprise_quotes set project_id = pid where id = r.id;
  end loop;
  for r in select e.id, e.lead_id, e.workspace_id, e.client_id, e.created_by, e.title from public.enterprise_events e where e.project_id is null loop
    select p.id into pid from public.enterprise_projects p where p.lead_id = r.lead_id;
    if pid is null then insert into public.enterprise_projects (workspace_id, title, client_id, created_by) values (r.workspace_id, r.title, r.client_id, r.created_by) returning id into pid; end if;
    update public.enterprise_events set project_id = pid where id = r.id;
  end loop;
  for r in select i.id, i.quote_id, i.shoot_id, i.workspace_id, i.client_id, i.created_by, i.invoice_number from public.enterprise_invoices i where i.project_id is null loop
    select coalesce((select q.project_id from public.enterprise_quotes q where q.id = r.quote_id), (select e.project_id from public.enterprise_events e where e.id::text = r.shoot_id and e.workspace_id = r.workspace_id)) into pid;
    if pid is null then insert into public.enterprise_projects (workspace_id, title, client_id, created_by) values (r.workspace_id, private.enterprise_job_title(r.invoice_number, (select name from public.enterprise_clients where id = r.client_id)), r.client_id, r.created_by) returning id into pid; end if;
    update public.enterprise_invoices set project_id = pid where id = r.id;
  end loop;
  perform private.enterprise_project_refresh(id) from public.enterprise_projects;
end $$;

do $$ declare f record; begin          -- helpers run only through triggers and the functions above
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname in
    ('enterprise_lead_budget','enterprise_default_workflow','enterprise_workspace_ready','enterprise_project_guard','enterprise_project_refresh','enterprise_job_title','enterprise_lead_project','enterprise_join_project','enterprise_after_link',
     'enterprise_shoot_child_after','enterprise_project_after','enterprise_invoice_details','enterprise_book_paid_invoice','enterprise_invoice_paid','enterprise_member_match','enterprise_member_joined','enterprise_crew_autolink') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
