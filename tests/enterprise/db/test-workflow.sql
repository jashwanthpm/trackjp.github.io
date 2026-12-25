-- Workflow, tracking link, rate card, paid invoices booking their shoots, direct team access. Run after every Enterprise migration.
\set ON_ERROR_STOP on
\set owner '11111111-1111-1111-1111-111111111111'
\set sam '22222222-2222-2222-2222-222222222222'
\set fin '33333333-3333-3333-3333-333333333333'
\set other '44444444-4444-4444-4444-444444444444'
truncate enterprise_workspaces cascade; truncate auth.users;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (:'owner', 'o@t.com', now(), '{}'), (:'sam', 'Sam@T.com', now(), '{}'), (:'fin', 'f@t.com', now(), '{}'), (:'other', 'x@t.com', now(), '{}');
create temp table k(name text primary key, id uuid, t text); grant all on k to anon, authenticated;
create function pg_temp.kid(n text) returns uuid language sql as $$ select id from k where name = n $$;
create function pg_temp.step(p uuid) returns text language sql as $$ select s.key from enterprise_projects j join enterprise_workflow_stages s on s.id = j.stage_id where j.id = p $$;

set role authenticated; select set_config('request.jwt.claim.sub', :'other', false); insert into k select 'ws2', enterprise_create_workspace('Other');
select set_config('request.jwt.claim.sub', :'owner', false); insert into k select 'ws', enterprise_create_workspace('Acme');
do $$ declare ws uuid := pg_temp.kid('ws'); v uuid; r record; j jsonb; tk text; n int; begin
  assert (select count(*) from enterprise_workflow_stages) = 9, 'a new company starts with the ready-made steps, and sees only its own';

  -- team: a confirmed login joins at once with the chosen role; their card is linked
  insert into enterprise_crew (workspace_id, name, email, employment_type, role) values (ws, 'Sam', 'sam@t.com', 'Weekend partner', 'Reels maker') returning id into v; insert into k values ('sam', v);
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws, ' SAM@t.com', 'shooter') returning * into r;
  assert r.status = 'active' and r.user_id = '22222222-2222-2222-2222-222222222222', 'joined directly';
  assert (select user_id from enterprise_crew where id = v) = r.user_id, 'card linked';
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws, 'nobody@t.com', 'editor') returning * into r; assert r.status = 'invited' and r.user_id is null, 'no login yet: stays an invitation';
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws, 'f@t.com', 'finance');

  -- a job begins with the lead and moves by itself
  insert into enterprise_leads (workspace_id, contact_name, event_type, event_date, location, budget, created_by) values (ws, 'Priya', 'Wedding', '2030-02-01', 'Kochi', 999999999, 'o') returning * into r; insert into k values ('lead', r.id);
  assert r.budget = 0, 'an impossible budget is no budget';
  select id, share_token into v, tk from enterprise_projects where lead_id = r.id; insert into k values ('job', v, tk);
  assert pg_temp.step(v) = 'enquiry' and (select title from enterprise_projects where id = v) = 'Priya · Wedding';
  update enterprise_leads set status = 'contacted' where id = r.id; assert pg_temp.step(v) = 'lead', pg_temp.step(v);
  insert into enterprise_quotes (workspace_id, lead_id, quote_number, title, status, token, data, created_by) values (ws, r.id, 'Q1', 'Q', 'sent', repeat('b', 32), '{"name":"Priya","events":[{"name":"Haldi","date":"2030-02-01"}]}', 'o') returning id into r; insert into k values ('q', r.id);
  assert pg_temp.step(v) = 'quote' and (select project_id from enterprise_quotes where id = r.id) = v;
  insert into enterprise_clients (workspace_id, name, created_by) values (ws, 'Priya', 'o') returning id into r; insert into k values ('c', r.id);

  -- approval needs an issued invoice; the invoice books its shoots when something is paid
  begin perform enterprise_client_approve(tk, 'Priya'); raise exception 'accepted'; exception when others then assert sqlerrm = 'There is nothing to approve yet.', sqlerrm; end;
  begin insert into enterprise_invoices (workspace_id, invoice_number, items, schedule, created_by) values (ws, 'BAD', '[]', '[{"percent":60},{"percent":60}]', 'o'); raise exception 'accepted'; exception when others then assert sqlerrm like 'The payment plan adds up%', sqlerrm; end;
  insert into enterprise_invoices (workspace_id, client_id, quote_id, invoice_number, status, items, events, schedule, theme, created_by) values (ws, pg_temp.kid('c'), pg_temp.kid('q'), 'INV-1', 'issued', '[{"description":"Wedding","qty":1,"rate":100000}]',
    '[{"name":"Haldi","date":"2030-02-01","venue":"Home","crew":{"Candid photo":2,"Drone":1}},{"name":"Wedding","date":"2030-02-02"},{"name":"Someday","date":""},{"name":"Odd","date":"not a date"}]', '[{"label":"Advance","percent":50}]', 'nope', 'o') returning * into r; insert into k values ('i', r.id);
  assert r.project_id = v and r.theme = 'gold' and pg_temp.step(v) = 'invoice', pg_temp.step(v);
  assert (select count(*) from enterprise_events) = 0, 'nothing booked before a payment';
  insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, recorded_by) values (ws, r.id, 50000, 'o');
  assert (select string_agg(title || '/' || event_date || '/' || fee || '/' || crew_needed, ', ' order by event_date) from enterprise_events) = 'Priya · Haldi/2030-02-01/50000.00/3, Priya · Wedding/2030-02-02/50000.00/2', (select string_agg(title || '/' || event_date || '/' || fee || '/' || crew_needed, ', ' order by event_date) from enterprise_events);
  assert (select requirements from enterprise_events where event_type = 'Haldi') = '{"Candid photo":2,"Drone":1}';
  assert (select shoot_id is not null and shoots_made from enterprise_invoices where id = r.id) and pg_temp.step(v) = 'approval';
  assert (select client_id from enterprise_projects where id = v) = pg_temp.kid('c'), 'client filled in';
  insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, recorded_by) values (ws, r.id, 50000, 'o');
  assert (select count(*) from enterprise_events) = 2, 'the second payment books nothing twice';

  -- the company's own step order is respected, and a step set by hand is kept
  update enterprise_projects set stage_id = (select id from enterprise_workflow_stages where key = 'data') where id = v;
  update enterprise_leads set contact_name = 'Priya N' where id = pg_temp.kid('lead'); assert pg_temp.step(v) = 'data', 'kept';
  update enterprise_projects set stage_id = (select id from enterprise_workflow_stages where key = 'approval') where id = v;
  begin update enterprise_projects set links = '[{"url":"javascript:alert(1)"}]' where id = v; raise exception 'accepted'; exception when others then assert sqlerrm like 'Every link%', sqlerrm; end;
  update enterprise_projects set links = '[{"label":"Album","url":"https://drive.example/x"}]', note = 'Hello' where id = v;
  begin update enterprise_projects set client_id = gen_random_uuid() where id = v; raise exception 'accepted'; exception when others then assert sqlerrm = 'Client not found.', sqlerrm; end;

  insert into enterprise_pricing (workspace_id, rates, margin) values (ws, '[{"name":"Candid photo","cost":10000}]', 25);
end $$;

-- the client: sees their own job, nothing private, and approves once
set role anon; select set_config('request.jwt.claim.sub', '', false);
do $$ declare j jsonb; tk text := (select t from k where name = 'job'); a timestamptz; begin
  j := enterprise_get_tracking(tk);
  assert j->>'title' = 'Priya N · Wedding' and j->>'client' = 'Priya' and jsonb_array_length(j->'events') = 2 and (j->>'can_approve')::boolean, j::text;
  assert (j#>>'{payment,total}')::numeric = 100000 and (j#>>'{payment,paid}')::numeric = 100000 and j#>>'{links,0,label}' = 'Album';
  assert j::text !~ 'payout|workspace_id|"fee"|"notes"', 'nothing internal';
  assert not exists (select 1 from jsonb_array_elements(j->'stages') s where s->>'key' = 'lead'), 'hidden steps stay hidden';
  assert enterprise_get_tracking(repeat('0', 32)) is null and enterprise_get_tracking('x') is null and enterprise_get_tracking(null) is null;
  begin perform enterprise_client_approve(tk, ' '); raise exception 'accepted'; exception when others then assert sqlerrm like 'Please type your name%', sqlerrm; end;
  a := enterprise_client_approve(tk, 'Priya'); assert enterprise_client_approve(tk, 'Someone else') = a, 'only once';
  assert enterprise_get_tracking(tk)->>'approved_by' = 'Priya';
  begin perform count(*) from enterprise_projects; raise exception 'accepted'; exception when insufficient_privilege then null; end;
  begin perform count(*) from enterprise_pricing; raise exception 'accepted'; exception when insufficient_privilege then null; end;
end $$;

-- team, data, work, done
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
do $$ declare ws uuid := pg_temp.kid('ws'); v uuid := pg_temp.kid('job'); e record; begin
  assert pg_temp.step(v) = 'crew', pg_temp.step(v);
  for e in select id from enterprise_events loop insert into enterprise_shoot_assignments (workspace_id, shoot_id, crew_id, assignment_role, payout_amount, created_by) values (ws, e.id::text, pg_temp.kid('sam'), 'Candid', 9000, 'o'); end loop;
  assert pg_temp.step(v) = 'crew';
  update enterprise_events set status = 'shot'; assert pg_temp.step(v) = 'data', pg_temp.step(v);
  update enterprise_shoot_assignments set data_received_at = now(); assert pg_temp.step(v) = 'work', pg_temp.step(v);
  begin insert into enterprise_production_tasks (workspace_id, shoot_id, title, delivery_link, created_by) values (ws, 'x', 'A', 'http://x', 'o'); raise exception 'accepted'; exception when check_violation then null; end;
  insert into enterprise_production_tasks (workspace_id, shoot_id, title, delivery_link, status, created_by) select ws, id::text, 'Photos', 'https://x.example', 'complete', 'o' from enterprise_events where event_type = 'Haldi';
  assert pg_temp.step(v) = 'done', pg_temp.step(v);
  update enterprise_projects set share_on = false where id = v; assert enterprise_get_tracking((select t from k where name = 'job')) is null, 'link switched off';
  delete from enterprise_workflow_stages where key = 'data'; assert (select count(*) from enterprise_workflow_stages) = 8;
end $$;
-- the shooter sees no money or jobs, may leave; another company sees nothing
select set_config('request.jwt.claim.sub', :'sam', false);
do $$ declare ws uuid := pg_temp.kid('ws'); begin
  assert (select count(*) from enterprise_projects) = 0 and (select count(*) from enterprise_pricing) = 0 and (select count(*) from enterprise_workflow_stages) = 0;
  assert (select count(*) from enterprise_notifications where title = 'You are now part of Acme') = 1, 'told';
  perform enterprise_leave_company(ws); assert (select count(*) from enterprise_workspace_members) = 0;
  begin perform enterprise_leave_company(ws); raise exception 'accepted'; exception when others then assert sqlerrm like 'You are not part%', sqlerrm; end;
  begin perform private.enterprise_book_paid_invoice(pg_temp.kid('i')); raise exception 'accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$ declare n int; begin assert (select margin from enterprise_pricing) = 25; update enterprise_pricing set margin = 1; get diagnostics n = row_count; assert n = 0, 'finance reads rates only'; end $$;
select set_config('request.jwt.claim.sub', :'other', false);
do $$ declare n int; begin
  assert (select count(*) from enterprise_projects) = 0 and (select count(*) from enterprise_pricing) = 0;
  begin insert into enterprise_clients (workspace_id, name, created_by) values (pg_temp.kid('ws2'), 'Z', 'x'); insert into enterprise_events (workspace_id, title, event_date, project_id, created_by) values (pg_temp.kid('ws2'), 'steal', '2030-01-01', pg_temp.kid('job'), 'x'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Job not found.', sqlerrm; end;
  begin insert into enterprise_pricing (workspace_id) values (pg_temp.kid('ws')); raise exception 'accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub', :'owner', false);
do $$ declare ws uuid := pg_temp.kid('ws'); v uuid; pid uuid; begin
  begin perform enterprise_leave_company(ws); raise exception 'accepted'; exception when others then assert sqlerrm = 'The owner cannot leave the company.', sqlerrm; end;
  insert into enterprise_events (workspace_id, title, event_date, created_by) values (ws, 'Walk-in', '2030-01-01', 'o') returning id, project_id into v, pid; assert pid is not null;
  delete from enterprise_events where id = v; assert not exists (select 1 from enterprise_projects where id = pid), 'an empty job goes with its only shoot';
  delete from enterprise_workspaces where id = ws;
end $$;
reset role;
\echo 'workflow: all checks passed'
