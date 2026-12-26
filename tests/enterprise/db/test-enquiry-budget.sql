\set ON_ERROR_STOP on
\set owner '11111111-1111-1111-1111-111111111111'
truncate enterprise_workspaces cascade; truncate auth.users;
insert into auth.users (id, email, raw_user_meta_data) values (:'owner', 'owner@jp.com', '{"full_name":"Jashwan"}');
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
select enterprise_create_workspace('Budget Co');
insert into enterprise_inquiry_forms (workspace_id, created_by, slug, title, config) select id, current_setting('request.jwt.claim.sub'), 'budget-co', 'Tell us about your wedding',
  '{"steps":[{"id":"s1","title":"A","fields":[{"id":"name","type":"text","label":"Name","required":true,"visible":true},{"id":"phone","type":"phone","label":"Phone / WhatsApp","required":false,"visible":true}]},{"id":"s2","title":"B","fields":[{"id":"message","type":"long","label":"Note"},{"id":"budget","type":"budget","label":"Budget (approx.)","required":true,"visible":true}]}]}' from enterprise_workspaces where name = 'Budget Co';
reset role;
\i supabase/migrations/20261226160000_enterprise_enquiry_budget_choices.sql
do $$ declare c jsonb; t text; n int; begin
  select config, title into c, t from enterprise_inquiry_forms where slug = 'budget-co';
  assert t = 'Tell us about your event', t; assert (c #>> '{steps,0,fields,1,required}')::boolean and c #>> '{steps,0,fields,1,label}' = 'Mobile number', c::text;
  assert c #>> '{steps,1,fields,0,id}' = 'message' and jsonb_array_length(c #> '{steps,1,fields,1,options}') = 4 and c #>> '{steps,0,title}' = 'A', 'order and titles stay: ' || c::text;
  update enterprise_inquiry_forms set config = jsonb_set(config, '{steps,0,fields,1,required}', 'false') where slug = 'budget-co';
end $$;
\i supabase/migrations/20261226160000_enterprise_enquiry_budget_choices.sql
do $$ declare c jsonb; begin select config into c from enterprise_inquiry_forms where slug = 'budget-co'; assert c #>> '{steps,0,fields,1,required}' = 'false', 'running it again keeps what the company chose';
  update enterprise_inquiry_forms set config = jsonb_set(config, '{steps,1,fields,1,options}', '["Not sure yet","Above ₹3 lakh"]') where slug = 'budget-co';
  begin update enterprise_inquiry_forms set config = jsonb_set(config, '{steps,1,fields,1,options}', '["a","b","c","d","e","f","g","h","i"]') where slug = 'budget-co'; raise exception 'saved'; exception when others then assert sqlerrm = 'The budget can have up to 8 choices.', sqlerrm; end;
end $$;
set role anon;
do $$ begin
  perform enterprise_submit_inquiry('budget-co', '{"name":"One","phone":"9000000001","budget":"300000","budget_choice":"Above ₹3 lakh"}');
  perform enterprise_submit_inquiry('budget-co', '{"name":"Two","phone":"9000000002","budget":"","budget_choice":"Not sure yet"}');
  perform enterprise_submit_inquiry('budget-co', '{"name":"Three","phone":"9000000003","budget":"75000","budget_choice":"made up"}');
  begin perform enterprise_submit_inquiry('budget-co', '{"name":"Four","phone":"9000000004","budget_choice":"made up"}'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Please fill in: Budget (approx.)' or sqlerrm = 'Please fill in: Your budget', sqlerrm; end;
end $$;
reset role;
do $$ begin
  assert (select budget = 300000 and answers = '{"Your budget":"Above ₹3 lakh"}' from enterprise_leads where contact_name = 'One'), 'choice and amount';
  assert (select budget = 0 and answers->>'Your budget' = 'Not sure yet' from enterprise_leads where contact_name = 'Two'), 'a choice without a number counts as an answer';
  assert (select budget = 75000 and answers = '{}' from enterprise_leads where contact_name = 'Three'), 'unknown choices are ignored';
end $$;
\echo ALL ENQUIRY BUDGET CHECKS PASSED
