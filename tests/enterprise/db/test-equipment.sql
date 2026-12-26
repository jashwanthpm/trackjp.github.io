-- Equipment and hard drives. Run after every Enterprise migration.
\set ON_ERROR_STOP on
truncate enterprise_workspaces cascade; truncate auth.users;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('11111111-1111-1111-1111-111111111111', 'o@t.com', now(), '{}'), ('33333333-3333-3333-3333-333333333333', 'f@t.com', now(), '{}'), ('44444444-4444-4444-4444-444444444444', 'x@t.com', now(), '{}');
create temp table k(name text primary key, id uuid); grant all on k to authenticated;
create function pg_temp.kid(n text) returns uuid language sql as $$ select id from k where name = n $$;
set role authenticated; select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false); insert into k select 'ws2', enterprise_create_workspace('Other');
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false); insert into k select 'ws', enterprise_create_workspace('Acme');
do $$ declare ws uuid := pg_temp.kid('ws'); e uuid; d uuid; c uuid; t text; begin
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws, 'f@t.com', 'finance');
  insert into enterprise_events (workspace_id, title, event_date, created_by) values (ws, 'Haldi', '2026-01-01', 'o') returning id into e;
  insert into enterprise_equipment (workspace_id, kind, name, capacity_gb, created_by) values (ws, 'drive', ' Disk 3 ', 2000, 'o') returning id, tag into d, t; insert into k values ('d', d);
  assert t ~ '^[A-HJ-NP-Z2-9]{6}$', t; assert (select name from enterprise_equipment where id = d) = 'Disk 3';
  begin insert into enterprise_equipment (workspace_id, kind, name, created_by) values (ws, 'drive', 'disk 3', 'o'); raise exception 'accepted'; exception when unique_violation then null; end;
  insert into enterprise_equipment (workspace_id, kind, name, holder, created_by) values (ws, 'camera', 'Canon R5', 'Sam', 'o') returning id into c; insert into enterprise_equipment (workspace_id, kind, name, created_by) values (ws, 'camera', 'Canon R5', 'o');
  assert (select count(*) from enterprise_equipment_moves where equipment_id = c and holder = 'Sam' and moved_by like '1111%') = 1;
  update enterprise_equipment set due_back = '2026-02-01', note = 'x' where id = c; assert (select count(*) from enterprise_equipment_moves where equipment_id = c) = 1, 'only a new person is a move';
  update enterprise_equipment set holder = ' ' where id = c; assert (select holder is null and due_back is null and held_since is null from enterprise_equipment where id = c); assert (select count(*) from enterprise_equipment_moves where equipment_id = c and holder is null) = 1;
  insert into enterprise_data_records (workspace_id, event_id, who, place, backup, created_by) values (ws, e, 'Sam', 'disk 3', 'NAS', 'o'), (ws, e, 'Lee', 'NAS', 'Disk 3', 'o');
  update enterprise_equipment set name = 'Seagate 3', tag = '' where id = d; assert (select tag from enterprise_equipment where id = d) = t, 'the sticker code stays';
  assert (select count(*) from enterprise_data_records where 'Seagate 3' in (place, backup)) = 2, 'a renamed drive keeps its shoots';
  begin update enterprise_equipment set workspace_id = pg_temp.kid('ws2') where id = d; raise exception 'accepted'; exception when others then assert sqlerrm <> 'accepted'; end;
  begin insert into enterprise_equipment_moves (workspace_id, equipment_id, holder) values (ws, c, 'Fake'); raise exception 'accepted'; exception when insufficient_privilege then null; end;
  delete from enterprise_equipment where id = c; assert (select count(*) from enterprise_equipment_moves where equipment_id = c) = 0;
end $$;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
do $$ declare n int; begin assert (select count(*) from enterprise_equipment) = 2; update enterprise_equipment set name = 'x'; get diagnostics n = row_count; assert n = 0, 'finance reads only'; end $$;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
do $$ begin
  assert (select count(*) from enterprise_equipment) = 0 and (select count(*) from enterprise_equipment_moves) = 0, 'another company sees nothing';
  begin insert into enterprise_equipment (workspace_id, name, created_by) values (pg_temp.kid('ws'), 'Z', 'x'); raise exception 'accepted'; exception when insufficient_privilege then null; end;
end $$;

-- stickers printed first, put on equipment later
reset role; create temp table st(code text); grant all on st to authenticated, anon; set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ declare ws uuid := pg_temp.kid('ws'); d uuid := pg_temp.kid('d'); a text[]; t text; e uuid; begin
  a := enterprise_make_stickers(ws, 3); assert array_length(a, 1) = 3 and (select count(*) from enterprise_stickers) = 3; insert into st select unnest(a);
  begin perform enterprise_make_stickers(ws, 201); raise exception 'accepted'; exception when others then assert sqlerrm like 'You can make%', sqlerrm; end;
  insert into enterprise_equipment (workspace_id, name, tag, created_by) values (ws, 'Bag', lower(a[1]), 'o') returning tag, id into t, e; assert t = a[1];
  begin insert into enterprise_equipment (workspace_id, name, tag, created_by) values (ws, 'Bag 2', a[1], 'o'); raise exception 'accepted'; exception when others then assert sqlerrm like 'The sticker%already%', sqlerrm; end;
  begin update enterprise_equipment set tag = 'ZZZZZZ' where id = d; raise exception 'accepted'; exception when others then assert sqlerrm like 'The code%not one of your%', sqlerrm; end;
  update enterprise_equipment set tag = a[2] where id = d; assert (select tag from enterprise_equipment where id = d) = a[2];
  delete from enterprise_equipment where id = e; insert into enterprise_equipment (workspace_id, name, tag, holder, place, created_by) values (ws, 'Bag 3', a[1], 'Sam', 'Shelf', 'o');
  begin insert into enterprise_stickers (code, workspace_id) values ('AAAAAA', ws); raise exception 'accepted'; exception when insufficient_privilege then null; end;
  perform enterprise_make_stickers(ws, 200); perform enterprise_make_stickers(ws, 200); begin perform enterprise_make_stickers(ws, 200); raise exception 'accepted'; exception when others then assert sqlerrm like 'You already have 401%', sqlerrm; end;
  update enterprise_workspaces set phone = '98765' where id = ws;
end $$;
reset role; set role anon;
do $$ declare a text[] := (select array_agg(code) from (select code from st) x); r jsonb; begin
  r := enterprise_equipment_public(a[1]); assert r->'item'->>'name' = 'Bag 3' and r->'studio'->>'name' = 'Acme' and r->'studio'->>'phone' = '98765', r::text; assert r::text not like '%Sam%' and r::text not like '%Shelf%', 'private details stay private';
  r := enterprise_equipment_public(a[3]); assert r->'item' = 'null' and r->'studio'->>'name' = 'Acme'; assert enterprise_equipment_public('ZZZZZZ') is null and enterprise_equipment_public(null) is null;
  begin perform enterprise_make_stickers(gen_random_uuid(), 1); raise exception 'accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role; set role authenticated;
insert into enterprise_sticker_settings (workspace_id, label, contact) values (pg_temp.kid('ws'), 'Acme gear', false);
do $$ begin assert (select enterprise_equipment_public(code)->'studio'->>'phone' from st limit 1) is null, 'phone can be hidden'; end $$;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
do $$ begin
  assert (select count(*) from enterprise_stickers) = 0 and (select count(*) from enterprise_sticker_settings) = 0;
  begin perform enterprise_make_stickers(pg_temp.kid('ws'), 1); raise exception 'accepted'; exception when others then assert sqlerrm like 'You cannot%', sqlerrm; end;
  begin insert into enterprise_equipment (workspace_id, name, tag, created_by) values (pg_temp.kid('ws2'), 'Z', (select code from st limit 1 offset 2), 'x'); raise exception 'accepted'; exception when others then assert sqlerrm like 'The code%', sqlerrm; end;
end $$;
