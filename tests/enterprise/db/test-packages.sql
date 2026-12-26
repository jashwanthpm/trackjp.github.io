\set ON_ERROR_STOP on
\i supabase/migrations/20261226180000_enterprise_packages_and_client_look.sql
\i supabase/migrations/20261226200000_enterprise_custom_client_colour.sql
\set owner '11111111-1111-1111-1111-111111111111'
\set outsider '33333333-3333-3333-3333-333333333333'
\set manager '55555555-5555-5555-5555-555555555555'
\set fin '66666666-6666-6666-6666-666666666666'
truncate enterprise_workspaces cascade; truncate auth.users;
insert into auth.users (id, email, raw_user_meta_data) values (:'owner', 'owner@jp.com', '{}'), (:'manager', 'm@jp.com', '{}'), (:'fin', 'f@jp.com', '{}'), (:'outsider', 'o@x.com', '{}');
create temp table t(ws uuid, w2 uuid, p1 uuid, p2 uuid, p3 uuid); grant all on t to anon, authenticated;
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
insert into t(ws) select enterprise_create_workspace('Pack Co');
select set_config('request.jwt.claim.sub', :'outsider', false); update t set w2 = enterprise_create_workspace('Other Co');
reset role;
insert into enterprise_workspace_members (workspace_id, user_id, email, display_name, role, status) select ws, :'manager', 'm@jp.com', 'Mia', 'manager', 'active' from t union all select ws, :'fin', 'f@jp.com', 'Fin', 'finance', 'active' from t;
insert into enterprise_inquiry_forms (workspace_id, created_by, slug) select ws, :'owner', 'pack-co' from t; insert into enterprise_inquiry_forms (workspace_id, created_by, slug) select w2, :'outsider', 'other-co' from t;
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ declare a uuid; b uuid; begin
  insert into enterprise_packages (workspace_id, name, price, includes, created_by, sort_order) select ws, 'Gold', 80000, 'Album', 'm', 2 from t returning id into a;
  insert into enterprise_packages (workspace_id, name, price, created_by, visible, sort_order) select ws, 'Hidden', 7777, 'm', false, 1 from t returning id into b;
  update t set p1 = a, p2 = b;
  begin insert into enterprise_packages (workspace_id, name, created_by) select w2, 'Sneaky', 'm' from t; raise exception 'saved'; exception when insufficient_privilege then null; end;
  begin insert into enterprise_packages (workspace_id, name, cover_url, created_by) select ws, 'Bad', 'javascript:x', 'm' from t; raise exception 'saved'; exception when check_violation then null; end;
  assert private.enterprise_owns_logo((select ws from t) || '/pk-abc.jpg') and not private.enterprise_owns_logo((select ws from t) || '/abc.jpg') and not private.enterprise_owns_logo((select w2 from t) || '/pk-abc.jpg'), 'managers add package photos, not logos';
end $$;
select set_config('request.jwt.claim.sub', :'fin', false);
do $$ declare n int; begin assert (select count(*) from enterprise_packages) = 2; update enterprise_packages set price = 1; get diagnostics n = row_count; assert n = 0, 'accounts can only look'; end $$;
select set_config('request.jwt.claim.sub', :'outsider', false);
do $$ declare a uuid; begin assert (select count(*) from enterprise_packages) = 0, 'another company sees nothing'; insert into enterprise_packages (workspace_id, name, created_by) select w2, 'Theirs', 'o' from t returning id into a; update t set p3 = a; end $$;
reset role; set role anon;
do $$ declare r jsonb; begin
  r := enterprise_get_packages('PACK-CO'); assert jsonb_array_length(r->'packages') = 1 and r #>> '{packages,0,name}' = 'Gold' and (r #>> '{packages,0,price}')::numeric = 80000 and r #>> '{studio,style}' = 'elegant' and r::text not like '%7777%', r::text;
  assert enterprise_get_packages('nobody') is null and enterprise_get_packages(null) is null and enterprise_get_packages('') is null;
  begin perform 1 from enterprise_packages; raise exception 'read'; exception when insufficient_privilege then null; end;
  perform enterprise_submit_inquiry('pack-co', jsonb_build_object('name', 'One', 'phone', '9000000001', 'package_id', (select p1 from t)));
  perform enterprise_submit_inquiry('pack-co', jsonb_build_object('name', 'Two', 'phone', '9000000002', 'package_id', (select p2 from t)));
  perform enterprise_submit_inquiry('pack-co', jsonb_build_object('name', 'Three', 'phone', '9000000003', 'package_id', (select p3 from t)));
  perform enterprise_submit_inquiry('pack-co', '{"name":"Four","phone":"9000000004","package_id":"x''; drop"}');
end $$;
reset role;
do $$ begin
  assert (select package_id = (select p1 from t) and answers->>'Package' = 'Gold' from enterprise_leads where contact_name = 'One');
  assert (select count(*) from enterprise_leads where contact_name in ('Two', 'Three', 'Four') and package_id is null and not (answers ? 'Package')) = 3, 'hidden, foreign and broken ones are ignored';
  update enterprise_inquiry_forms set packages_page = '{"title":"Hi","show_prices":false}' where slug = 'pack-co'; update enterprise_workspaces set client_style = 'light', client_color = 'rose' where id = (select ws from t);
  assert enterprise_get_packages('pack-co')::text not like '%80000%' and enterprise_get_packages('pack-co')->>'title' = 'Hi', 'prices stay private when switched off';
  assert enterprise_get_public_form('pack-co')->>'style' = 'light' and enterprise_get_public_form('pack-co')->>'color' = 'rose';
  begin update enterprise_workspaces set client_style = 'neon'; raise exception 'saved'; exception when check_violation then null; end;
  update enterprise_workspaces set client_color = '#1a2a6c' where id = (select ws from t); assert enterprise_get_public_form('pack-co')->>'color' = '#1a2a6c', 'a colour of their own';
  begin update enterprise_workspaces set client_color = '#12;x'; raise exception 'saved'; exception when check_violation then null; end; update enterprise_workspaces set client_color = 'rose' where id = (select ws from t);
  delete from enterprise_packages where id = (select p1 from t); assert (select package_id is null from enterprise_leads where contact_name = 'One'), 'the enquiry stays';
end $$;
\i supabase/migrations/20261226180000_enterprise_packages_and_client_look.sql
do $$ begin assert (select client_style = 'light' and client_color = 'rose' from enterprise_workspaces where id = (select ws from t)), 'running it again changes nothing'; end $$;
\echo ALL PACKAGE CHECKS PASSED
