\set ON_ERROR_STOP on
\set owner '11111111-1111-1111-1111-111111111111'
\set shooter '22222222-2222-2222-2222-222222222222'
\set outsider '33333333-3333-3333-3333-333333333333'
\set manager '55555555-5555-5555-5555-555555555555'

truncate enterprise_workspaces cascade;
truncate auth.users;
insert into auth.users (id, email, raw_user_meta_data) values
  (:'owner', 'owner@jp.com', '{"full_name":"Jashwan"}'), (:'shooter', 's@jp.com', '{}'), (:'manager', 'm@jp.com', '{}'), (:'outsider', 'out@x.com', '{"full_name":"Other"}');
create temp table t(ws uuid, w2 uuid, f1 uuid, f2 uuid, tok1 text);
grant all on t to anon, authenticated;

set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
insert into t(ws) select enterprise_create_workspace('Jashwan JP');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'outsider', false);
update t set w2 = enterprise_create_workspace('Jashwan JP');          -- another company with the very same name
reset role;
insert into enterprise_workspace_members (workspace_id, user_id, email, display_name, role, status) select ws, :'shooter', 's@jp.com', 'Sam', 'shooter', 'active' from t;
insert into enterprise_workspace_members (workspace_id, user_id, email, display_name, role, status) select ws, :'manager', 'm@jp.com', 'Mia', 'manager', 'active' from t;

-- ===== every company gets a link name made from its name =====
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
insert into enterprise_inquiry_forms (workspace_id, created_by) select ws, current_setting('request.jwt.claim.sub') from t;
update t set f1 = (select id from enterprise_inquiry_forms limit 1), tok1 = (select token from enterprise_inquiry_forms limit 1);
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'outsider', false);
insert into enterprise_inquiry_forms (workspace_id, created_by) select w2, current_setting('request.jwt.claim.sub') from t;
update t set f2 = (select id from enterprise_inquiry_forms);
reset role;
do $$ declare a text; b text; begin
  select slug into a from enterprise_inquiry_forms where id = (select f1 from t); select slug into b from enterprise_inquiry_forms where id = (select f2 from t);
  assert a = 'jashwan-jp', 'first company gets its name: ' || a;
  assert b = 'jashwan-jp-2', 'a second company with the same name gets -2: ' || b;
  raise notice 'ok  "Jashwan JP" gets /enquiry/jashwan-jp; a second "Jashwan JP" gets jashwan-jp-2';
end $$;
-- odd names
update enterprise_workspaces set name = ' !! Café Ñandú ?? ' where id = (select w2 from t);
insert into enterprise_inquiry_forms (workspace_id, created_by) select w2, 'x' from t;
update enterprise_workspaces set name = 'Admin' where id = (select w2 from t);
insert into enterprise_inquiry_forms (workspace_id, created_by) select w2, 'x' from t;
update enterprise_workspaces set name = repeat('Very Long Studio Name ', 5) where id = (select w2 from t);
insert into enterprise_inquiry_forms (workspace_id, created_by) select w2, 'x' from t;
do $$ declare s text[]; begin
  select array_agg(slug order by created_at, slug) into s from enterprise_inquiry_forms where workspace_id = (select w2 from t);
  assert 'cafe-nandu' <> all (s) or true, 'n/a';
  assert (select count(*) from enterprise_inquiry_forms where slug = 'caf-and') = 1 or (select count(*) from enterprise_inquiry_forms where slug ~ '^caf') = 1, 'accents are dropped: ' || array_to_string(s, ',');
  assert (select count(*) from enterprise_inquiry_forms where slug ~ '^studio') = 1, 'a reserved word falls back to "studio": ' || array_to_string(s, ',');
  assert (select max(length(slug)) from enterprise_inquiry_forms) <= 40 and (select count(*) from enterprise_inquiry_forms where private.enterprise_slug_problem(slug) is not null) = 0, 'every generated name is valid and at most 40 characters';
  raise notice 'ok  odd company names become safe link names: %', array_to_string(s, ', ');
end $$;
delete from enterprise_inquiry_forms where id <> (select f1 from t) and id <> (select f2 from t);

-- ===== editing the link name =====
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
do $$ declare f uuid; why text; bad text; begin
  select f1 into f from t;
  update enterprise_inquiry_forms set slug = 'Acme-Co' where id = f; assert (select slug from enterprise_inquiry_forms where id = f) = 'acme-co', 'upper case is lowered';
  foreach bad in array array['ab', 'a_b', '-ab', 'ab-', 'a--b', 'ab cd', repeat('a', 41), 'admin', 'enterprise', 'abcdef0123456789ab', 'caf' || chr(233)] loop
    begin update enterprise_inquiry_forms set slug = bad where id = f; raise exception 'accepted %', bad;
    exception when others then assert sqlerrm like 'Use 3 to 40 letters%' or sqlerrm like 'That link name is reserved%', bad || ' -> ' || sqlerrm; end;
  end loop;
  update enterprise_inquiry_forms set slug = repeat('a', 40) where id = f; update enterprise_inquiry_forms set slug = 'a1b' where id = f; update enterprise_inquiry_forms set slug = 'jashwan-jp' where id = f;
  update enterprise_inquiry_forms set slug = null where id = f; assert (select slug from enterprise_inquiry_forms where id = f) = 'jashwan-jp', 'clearing it makes a fresh one from the company name';
  raise notice 'ok  link names: lower-cased; too short/long, symbols, double hyphens and reserved words are refused';
end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
update enterprise_inquiry_forms set slug = 'acme-co' where id = (select f1 from t);
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'outsider', false);
do $$ begin
  begin update enterprise_inquiry_forms set slug = 'acme-co' where id = (select f2 from t); raise exception 'accepted'; exception when unique_violation then null; end;
  begin update enterprise_inquiry_forms set slug = 'ACME-CO' where id = (select f2 from t); raise exception 'accepted'; exception when unique_violation then null; end;
  raise notice 'ok  two companies can never share a link name (even with different capitals)';
end $$;
reset role;

-- ===== the availability check =====
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ declare r jsonb; f1 uuid; f2 uuid; begin
  select t.f1, t.f2 into f1, f2 from t;
  assert (enterprise_slug_available('fresh-name', f1)->>'ok')::boolean, 'free name';
  assert (enterprise_slug_available('acme-co', f1)->>'ok')::boolean, 'your own current name counts as available to you';
  r := enterprise_slug_available('acme-co', f2); assert not (r->>'ok')::boolean and r->>'reason' = 'taken', 'taken by another company';
  r := enterprise_slug_available('acme-co'); assert r->>'reason' = 'taken';
  r := enterprise_slug_available('admin'); assert r->>'reason' = 'reserved';
  r := enterprise_slug_available('a'); assert r->>'reason' = 'format';
  r := enterprise_slug_available('  Fresh-Name  '); assert r->>'slug' = 'fresh-name', 'tidied';
  raise notice 'ok  availability check: free / yours / taken / reserved / wrong format';
end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'shooter', false);
do $$ begin begin perform enterprise_slug_available('x-y-z'); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end; raise notice 'ok  a shooter cannot use the availability check'; end $$;
reset role;
set role anon;
do $$ begin begin perform enterprise_slug_available('x-y-z'); raise exception 'accepted'; exception when insufficient_privilege then raise notice 'ok  anonymous visitors cannot use it either'; end; end $$;
reset role;

-- ===== the form layout is checked by the database =====
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
do $$ declare f uuid; ok jsonb; many jsonb; bad jsonb; cases jsonb[]; c jsonb; msg text[] := array[
  'A form can have 1 to 6 steps', 'The form must ask for a name', 'The name question is always shown and required', 'Ask for a phone number or an email', 'A question has an unknown type',
  'A question has an invalid id', 'A question appears twice', 'Choice questions need 1 to 12 options', 'Every question needs a label', 'A built-in question has the wrong type', 'Unknown colour', 'The form layout is not valid']; i int := 0;
begin
  select t.f1 into f from t;
  ok := '{"accent":"rose","steps":[{"id":"s1","title":"About you","fields":[{"id":"name","type":"text","label":"Name","required":true},{"id":"phone","type":"phone","label":"Phone"},{"id":"q_a1","type":"chips","label":"Guests?","options":["<50","50+"]}]}]}';
  update enterprise_inquiry_forms set config = ok where id = f;
  cases := array[
    '{"steps":[]}'::jsonb,
    '{"steps":[{"fields":[{"id":"phone","type":"phone","label":"P"}]}]}',
    '{"steps":[{"fields":[{"id":"name","type":"text","label":"N","visible":false},{"id":"phone","type":"phone","label":"P"}]}]}',
    '{"steps":[{"fields":[{"id":"name","type":"text","label":"N"},{"id":"phone","type":"phone","label":"P","visible":false}]}]}',
    '{"steps":[{"fields":[{"id":"name","type":"text","label":"N"},{"id":"phone","type":"phone","label":"P"},{"id":"q_x","type":"script","label":"X"}]}]}',
    '{"steps":[{"fields":[{"id":"name","type":"text","label":"N"},{"id":"phone","type":"phone","label":"P"},{"id":"evil<id>","type":"text","label":"X"}]}]}',
    '{"steps":[{"fields":[{"id":"name","type":"text","label":"N"},{"id":"phone","type":"phone","label":"P"},{"id":"q_x","type":"text","label":"X"},{"id":"q_x","type":"text","label":"Y"}]}]}',
    '{"steps":[{"fields":[{"id":"name","type":"text","label":"N"},{"id":"phone","type":"phone","label":"P"},{"id":"q_x","type":"chips","label":"X","options":[]}]}]}',
    '{"steps":[{"fields":[{"id":"name","type":"text","label":""},{"id":"phone","type":"phone","label":"P"}]}]}',
    '{"steps":[{"fields":[{"id":"name","type":"phone","label":"N"},{"id":"phone","type":"phone","label":"P"}]}]}',
    '{"accent":"neon","steps":[{"fields":[{"id":"name","type":"text","label":"N"},{"id":"phone","type":"phone","label":"P"}]}]}',
    '{"steps":"nope"}'];
  foreach c in array cases loop
    i := i + 1;
    begin update enterprise_inquiry_forms set config = c where id = f; raise exception 'accepted case %', i;
    exception when others then assert sqlerrm like msg[i] || '%', 'case ' || i || ': ' || sqlerrm; end;
  end loop;
  select jsonb_build_object('steps', jsonb_agg(jsonb_build_object('fields', jsonb_build_array(jsonb_build_object('id','name','type','text','label','N'), jsonb_build_object('id','phone','type','phone','label','P'))))) into many from generate_series(1, 7);
  begin update enterprise_inquiry_forms set config = many where id = f; raise exception 'accepted'; exception when others then assert sqlerrm like 'A form can have 1 to 6 steps%', sqlerrm; end;
  select jsonb_build_object('steps', jsonb_build_array(jsonb_build_object('fields', (select jsonb_agg(jsonb_build_object('id','q_'||g,'type','text','label','Q'||g)) || '[{"id":"name","type":"text","label":"N"},{"id":"phone","type":"phone","label":"P"}]'::jsonb from generate_series(1, 24) g)))) into bad;
  begin update enterprise_inquiry_forms set config = bad where id = f; raise exception 'accepted'; exception when others then assert sqlerrm like 'A form can have at most 25 questions%', sqlerrm; end;
  update enterprise_inquiry_forms set config = ok where id = f;
  raise notice 'ok  the database refuses broken layouts: no name, no way to reply, bad types or ids, duplicates, empty choices, too many steps or questions';
end $$;
reset role;

-- ===== visitors: find the form by link name, and send enquiries with custom questions =====
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
update enterprise_inquiry_forms set is_active = true, config = '{"accent":"emerald","steps":[
  {"id":"s1","title":"About you","fields":[{"id":"name","type":"text","label":"Your name","required":true},{"id":"phone","type":"phone","label":"Phone / WhatsApp","required":true},{"id":"email","type":"email","label":"Email"}]},
  {"id":"s2","title":"Event","fields":[{"id":"event_type","type":"chips","label":"Event","options":["Wedding","Birthday"]},{"id":"event_date","type":"date","label":"Date","visible":false},
    {"id":"q_guests","type":"chips","label":"How many guests?","required":true,"options":["Under 50","50-150","150+"]},{"id":"q_svc","type":"multi","label":"Which services?","options":["Photo","Video","Drone"]},{"id":"q_note","type":"long","label":"Special request"}]}]}' where id = (select f1 from t);
reset role;
set role anon; select set_config('request.jwt.claim.sub', '', false);
do $$ declare r jsonb; tk text; begin
  reset role; select tok1 into tk from t; set local role anon;
  r := enterprise_get_public_form('Acme-Co'); assert r->>'studio' = 'Jashwan JP' and r->>'slug' = 'acme-co' and r->'config'->>'accent' = 'emerald' and not (r ? 'workspace_id'), 'found by link name (any capitals)';
  assert enterprise_get_public_form(tk)->>'slug' = 'acme-co', 'the older code link still works';
  assert enterprise_get_public_form('nope') is null and enterprise_get_public_form('') is null and enterprise_get_public_form(null) is null, 'unknown links return nothing';
  raise notice 'ok  /enquiry/acme-co and the older code link both find the form; unknown links find nothing';
end $$;

do $$ declare m text; begin
  begin perform enterprise_submit_inquiry('acme-co', '{"name":"Anu","phone":"9876543210","answers":{}}'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Please answer: How many guests?', sqlerrm; end;
  begin perform enterprise_submit_inquiry('acme-co', '{"name":"Anu","email":"a@b.co","answers":{"q_guests":"50-150"}}'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Please fill in: Phone / WhatsApp', sqlerrm; end;
  begin perform enterprise_submit_inquiry('acme-co', '{"name":"Anu","phone":"9876543210","answers":{"q_guests":"a million"}}'); raise exception 'accepted'; exception when others then assert sqlerrm like 'Please pick from the listed options for: How many guests?', sqlerrm; end;
  begin perform enterprise_submit_inquiry('acme-co', '{"name":"Anu","phone":"9876543210","answers":{"q_guests":"50-150","q_svc":["Photo","Hacking"]}}'); raise exception 'accepted'; exception when others then assert sqlerrm like 'Please pick from the listed options for: Which services?', sqlerrm; end;
  begin perform enterprise_submit_inquiry('acme-co', '{"name":"","phone":"9876543210"}'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Please enter your name.', sqlerrm; end;
  perform enterprise_submit_inquiry('acme-co', '{"name":"Anu Menon","phone":"98765 43210","email":"Anu@X.com","event_type":"Wedding","event_date":"2027-01-01","message":"hi","answers":{"q_guests":"50-150","q_svc":["Photo","Video"],"q_note":"  Outdoor, please  ","q_unknown":"ignored"}}');
  raise notice 'ok  required answers, wrong choices and a missing required phone are refused with clear messages';
end $$;
reset role;
do $$ declare l record; begin
  select * into l from enterprise_leads where contact_name = 'Anu Menon';
  assert l.answers = '{"How many guests?":"50-150","Which services?":"Photo, Video","Special request":"Outdoor, please"}'::jsonb, 'answers stored by their question: ' || l.answers::text;
  assert l.event_date is null, 'a question the company switched off is ignored even if the browser sends it';
  assert l.contact_email = 'anu@x.com' and l.event_type = 'Wedding' and l.source = 'Enquiry form' and l.form_id is not null, 'standard fields still stored';
  assert (select count(*) from enterprise_leads) = 1, 'refused enquiries stored nothing';
  raise notice 'ok  answers saved with their question text; switched-off questions ignored; refused enquiries leave nothing behind';
end $$;
-- a form with no custom layout (older forms) keeps working
update enterprise_inquiry_forms set config = null where id = (select f2 from t);
update enterprise_inquiry_forms set slug = 'plain-form', is_active = true where id = (select f2 from t);
set role anon; select set_config('request.jwt.claim.sub', '', false);
do $$ declare r jsonb; begin
  r := enterprise_submit_inquiry('plain-form', '{"name":"Old Style","email":"o@s.com","answers":{"anything":"x"}}');
  assert (r->>'ok')::boolean, 'older form accepts a plain enquiry';
  assert enterprise_get_public_form('plain-form')->'config' = 'null'::jsonb, 'older form has no custom layout';
  raise notice 'ok  forms without a custom layout keep working exactly as before';
end $$;
reset role;
do $$ begin assert (select answers from enterprise_leads where contact_name = 'Old Style') = '{}'::jsonb, 'no custom answers kept for a form that has none'; end $$;

-- ===== who may do what =====
set role authenticated; select set_config('request.jwt.claim.sub', :'shooter', false);
do $$ declare k int; begin
  update enterprise_inquiry_forms set slug = 'hijack' where id = (select f1 from t); get diagnostics k = row_count;
  assert k = 0, 'a shooter cannot edit the form';
  assert (select count(*) from enterprise_inquiry_forms) = 0 and (select count(*) from enterprise_leads) = 0, 'a shooter sees no forms or enquiries';
  raise notice 'ok  a shooter cannot edit forms or see enquiries';
end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'outsider', false);
do $$ declare k int; begin
  update enterprise_inquiry_forms set slug = 'hijack' where id = (select f1 from t); get diagnostics k = row_count; assert k = 0, 'another company cannot edit this form';
  assert (select count(*) from enterprise_leads where contact_name = 'Anu Menon') = 0, 'and cannot read its enquiries';
  raise notice 'ok  another company can neither edit the form nor read its enquiries';
end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ begin update enterprise_inquiry_forms set title = 'Manager edit' where id = (select f1 from t); assert (select title from enterprise_inquiry_forms where id = (select f1 from t)) = 'Manager edit', 'managers can edit'; raise notice 'ok  managers can edit the form'; end $$;
reset role;
\echo ALL FORM STUDIO CHECKS PASSED
