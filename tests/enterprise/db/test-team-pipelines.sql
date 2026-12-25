-- Team invitations, custom pipelines and work notifications. Run after setup.sql and every Enterprise migration.
\set ON_ERROR_STOP on
\set owner '11111111-1111-1111-1111-111111111111'
\set editor '22222222-2222-2222-2222-222222222222'
\set outsider '33333333-3333-3333-3333-333333333333'
\set shooter '66666666-6666-6666-6666-666666666666'
truncate enterprise_workspaces cascade; truncate auth.users;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  (:'owner', 'owner@t.com', now(), '{}'), (:'editor', 'Ed@T.com', null, '{}'), (:'outsider', 'nope@t.com', null, '{}'), (:'shooter', 's@t.com', null, '{}');   -- they confirm their email after being invited
create temp table k(name text primary key, id uuid); grant all on k to anon, authenticated;

set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
insert into k select 'ws', enterprise_create_workspace('Team Co');
do $$ declare ws uuid := (select id from k where name = 'ws'); v uuid; begin
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws, 'ed@t.com', 'editor') returning id into v; insert into k values ('inv', v);
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws, 'nope@t.com', 'admin') returning id into v; insert into k values ('inv2', v);
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws, 's@t.com', 'shooter') returning id into v; insert into k values ('inv3', v);
  insert into enterprise_pipeline_stages (workspace_id, pipeline_type, name, sort_order) values (ws, 'Baby shoots', 'To do', 1) returning id into v; insert into k values ('stage', v);
  begin insert into enterprise_pipeline_stages (workspace_id, pipeline_type, name) values (ws, '  ', 'x'); raise exception 'accepted'; exception when check_violation then null; end;
  insert into enterprise_events (workspace_id, title, event_date, fee, created_by) values (ws, 'Sharma', '2030-01-01', 90000, '1') returning id into v; insert into k values ('ev', v);
  insert into enterprise_events (workspace_id, title, event_date, created_by) values (ws, 'No work yet', '2030-01-02', '1');
  assert (select count(*) from enterprise_my_invites()) = 0, 'the owner has no invitations';
  begin perform enterprise_respond_invite((select id from k where name = 'inv'), true); raise exception 'accepted'; exception when others then assert sqlerrm = 'This invitation is no longer open.', sqlerrm; end;
end $$;

reset role; update auth.users set email_confirmed_at = now() where id <> :'outsider'; set role authenticated;
-- An unconfirmed email address sees and accepts nothing.
select set_config('request.jwt.claim.sub', :'outsider', false);
do $$ begin
  assert (select count(*) from enterprise_my_invites()) = 0;
  begin perform enterprise_respond_invite((select id from k where name = 'inv2'), true); raise exception 'accepted'; exception when others then assert sqlerrm = 'This invitation is no longer open.', sqlerrm; end;
  begin perform enterprise_work_shoots((select id from k where name = 'ws')); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
  begin perform private.enterprise_confirmed_email(); raise exception 'accepted'; exception when insufficient_privilege then null; end;
end $$;

-- The invited editor sees it, joins, and then sees stages but cannot change them.
select set_config('request.jwt.claim.sub', :'editor', false);
do $$ declare ws uuid := (select id from k where name = 'ws'); n int; begin
  assert (select workspace || '/' || role from enterprise_my_invites()) = 'Team Co/editor';
  assert (select count(*) from enterprise_pipeline_stages) = 0, 'nothing is visible before joining';
  perform enterprise_respond_invite((select id from k where name = 'inv'), true);
  assert (select count(*) from enterprise_my_invites()) = 0;
  assert (select count(*) from enterprise_pipeline_stages) = 1, 'editors read stages';
  update enterprise_pipeline_stages set name = 'x'; get diagnostics n = row_count; assert n = 0, 'editors cannot change stages';
  assert (select count(*) from enterprise_events) = 0, 'editors still cannot read shoots and fees directly';
  begin perform enterprise_respond_invite((select id from k where name = 'inv'), true); raise exception 'accepted'; exception when others then assert sqlerrm = 'This invitation is no longer open.', sqlerrm; end;
end $$;
select set_config('request.jwt.claim.sub', :'shooter', false);
do $$ begin perform enterprise_respond_invite((select id from k where name = 'inv3'), false); assert (select count(*) from enterprise_my_invites()) = 0, 'declined'; end $$;

-- Assigning work tells that person once, and nobody else.
select set_config('request.jwt.claim.sub', :'owner', false);
do $$ declare ws uuid := (select id from k where name = 'ws'); t uuid; begin
  assert (select count(*) from enterprise_notifications where kind = 'team') = 1, 'the owner hears that someone joined';
  assert not exists (select 1 from enterprise_workspace_members where email = 's@t.com'), 'declining removes the invitation';
  insert into enterprise_production_tasks (workspace_id, shoot_id, title, assigned_to, due_date, created_by) values (ws, (select id::text from k where name = 'ev'), 'Album', '22222222-2222-2222-2222-222222222222', '2030-02-01', '1') returning id into t;
  update enterprise_production_tasks set notes = 'x', assigned_to = assigned_to where id = t;
  insert into enterprise_production_tasks (workspace_id, shoot_id, title, assigned_to, created_by) values (ws, 'x', 'Mine', '11111111-1111-1111-1111-111111111111', '1');
  assert (select count(*) from enterprise_notifications where kind = 'task') = 0, 'not shown to the owner';
  insert into enterprise_leads (workspace_id, contact_name, assigned_to, created_by) values (ws, 'Asha', '11111111-1111-1111-1111-111111111111', '1');
  assert (select count(*) from enterprise_notifications where kind = 'lead' and title like 'Lead given%') = 0, 'no alert for a lead you give yourself';
end $$;
select set_config('request.jwt.claim.sub', :'editor', false);
do $$ begin
  assert (select string_agg(title || '|' || body, ',') from enterprise_notifications where kind = 'task') = 'New work for you: Album|Due 01 Feb 2030';
  assert (select string_agg(title, ',') from enterprise_work_shoots((select id from k where name = 'ws'))) = 'Sharma', 'only shoots with work';
end $$;

-- A client opening a quotation is announced once.
reset role;
insert into enterprise_quotes (workspace_id, quote_number, title, status, token, data, created_by)
  select id, 'Q-1', 'Wedding quotation', 'sent', repeat('a', 32), '{}', '1' from k where name = 'ws';
set role anon; select set_config('request.jwt.claim.sub', '', false);
select enterprise_get_quote(repeat('a', 32)) is not null, enterprise_get_quote(repeat('a', 32)) is not null;
do $$ begin perform enterprise_my_invites(); raise exception 'accepted'; exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin assert (select count(*) from enterprise_notifications where kind = 'quote') = 1; end $$;

-- Crew can send an expense, but not one that is already approved.
insert into enterprise_workspace_members (workspace_id, user_id, email, role, status) select id, :'shooter', 's@t.com', 'shooter', 'active' from k where name = 'ws';
set role authenticated; select set_config('request.jwt.claim.sub', :'shooter', false);
do $$ declare ws uuid := (select id from k where name = 'ws'); me text := auth.uid()::text; begin
  insert into enterprise_shoot_expenses (workspace_id, shoot_id, submitted_by, category, description, amount) values (ws, 'x', me, 'travel', 'Cab', 500);
  begin insert into enterprise_shoot_expenses (workspace_id, shoot_id, submitted_by, category, description, amount, status) values (ws, 'x', me, 'travel', 'Cab', 500, 'approved'); raise exception 'accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub', :'owner', false);
insert into enterprise_shoot_expenses (workspace_id, shoot_id, submitted_by, category, description, amount, status) select id, 'x', :'owner', 'food', 'Lunch', 300, 'approved' from k where name = 'ws';
reset role;
\echo 'team and pipelines: all checks passed'
