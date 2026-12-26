-- Data Collection: where each person's data is kept. Run after every Enterprise migration.
\set ON_ERROR_STOP on
truncate enterprise_workspaces cascade; truncate auth.users;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('11111111-1111-1111-1111-111111111111', 'o@t.com', now(), '{}'), ('33333333-3333-3333-3333-333333333333', 'f@t.com', now(), '{}'), ('44444444-4444-4444-4444-444444444444', 'x@t.com', now(), '{}');
create temp table k(name text primary key, id uuid); grant all on k to authenticated;
create function pg_temp.kid(n text) returns uuid language sql as $$ select id from k where name = n $$;
set role authenticated; select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false); insert into k select 'ws2', enterprise_create_workspace('Other');
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false); insert into k select 'ws', enterprise_create_workspace('Acme');
do $$ declare ws uuid := pg_temp.kid('ws'); e uuid; e2 uuid; c uuid; a uuid; r uuid; begin
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws, 'f@t.com', 'finance');
  insert into enterprise_crew (workspace_id, name) values (ws, 'Sam') returning id into c;
  insert into enterprise_events (workspace_id, title, event_date, created_by) values (ws, 'Haldi', '2026-01-01', 'o') returning id into e; insert into k values ('e', e);
  insert into enterprise_events (workspace_id, title, event_date, created_by) values (ws, 'Wedding', '2026-01-02', 'o') returning id into e2;
  insert into enterprise_shoot_assignments (workspace_id, shoot_id, crew_id, created_by) values (ws, e::text, c, 'o') returning id into a;
  begin insert into enterprise_data_records (workspace_id, event_id, assignment_id, who, place, created_by) values (ws, e2, a, 'Sam', 'HD', 'o'); raise exception 'accepted'; exception when others then assert sqlerrm like 'That person is not%', sqlerrm; end;
  begin insert into enterprise_data_records (workspace_id, event_id, who, place, created_by) values (ws, e, 'Sam', '  ', 'o'); raise exception 'accepted'; exception when check_violation then null; end;
  insert into enterprise_data_records (workspace_id, event_id, assignment_id, who, place, created_by) values (ws, e, a, 'Sam', 'Hard disk 3', 'o') returning id into r;
  assert (select data_received_at from enterprise_shoot_assignments where id = a) is not null, 'received by itself';
  delete from enterprise_shoot_assignments where id = a; assert (select who from enterprise_data_records where id = r and assignment_id is null) = 'Sam', 'the place stays when the shooter is removed';
  insert into enterprise_shoot_assignments (workspace_id, shoot_id, crew_id, created_by) values (ws, e2::text, c, 'o') returning id into a;
  insert into enterprise_data_records (workspace_id, event_id, assignment_id, who, place, created_by) values (ws, e2, a, 'Sam', 'NAS', 'o');
  delete from enterprise_events where id = e2; assert (select count(*) from enterprise_data_records) = 1, 'a shoot can still be deleted';
end $$;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
do $$ declare n int; begin assert (select count(*) from enterprise_data_records) = 1; update enterprise_data_records set place = 'x'; get diagnostics n = row_count; assert n = 0, 'finance reads only'; end $$;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
do $$ begin
  assert (select count(*) from enterprise_data_records) = 0, 'another company sees nothing';
  begin insert into enterprise_data_records (workspace_id, event_id, who, place, created_by) values (pg_temp.kid('ws2'), pg_temp.kid('e'), 'Z', 'Z', 'x'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Shoot not found.', sqlerrm; end;
end $$;
reset role; set role anon;
do $$ begin begin perform count(*) from enterprise_data_records; raise exception 'accepted'; exception when insufficient_privilege then null; end; end $$;
reset role; delete from enterprise_workspaces;
\echo 'data: all checks passed'
