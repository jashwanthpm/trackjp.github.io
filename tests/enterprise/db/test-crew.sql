\set ON_ERROR_STOP on
\set owner '11111111-1111-1111-1111-111111111111'
\set outsider '33333333-3333-3333-3333-333333333333'
\set finance '44444444-4444-4444-4444-444444444444'
\set manager '55555555-5555-5555-5555-555555555555'
\set sam '66666666-6666-6666-6666-666666666666'
\set lee '77777777-7777-7777-7777-777777777777'

truncate enterprise_workspaces cascade;
truncate auth.users;
insert into auth.users (id, email, raw_user_meta_data) values
  (:'owner', 'owner@jp.com', '{"full_name":"Jashwan"}'), (:'manager', 'm@jp.com', '{}'), (:'finance', 'f@jp.com', '{}'), (:'sam', 'sam@jp.com', '{}'), (:'lee', 'lee@jp.com', '{}'), (:'outsider', 'out@x.com', '{"full_name":"Other"}');
create temp table k(name text primary key, id uuid); grant all on k to anon, authenticated;
create temp table w(ws uuid, w2 uuid); grant all on w to anon, authenticated;

set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false); insert into w(ws) select enterprise_create_workspace('Jashwan JP'); reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'outsider', false); update w set w2 = enterprise_create_workspace('Other Co'); reset role;
insert into enterprise_workspace_members (workspace_id, user_id, email, display_name, role, status)
  select ws, v.u, v.e, v.n, v.r, 'active' from w, (values (:'manager', 'm@jp.com', 'Mia', 'manager'), (:'finance', 'f@jp.com', 'Fin', 'finance'), (:'sam', 'sam@jp.com', 'Sam', 'shooter'), (:'lee', 'lee@jp.com', 'Lee', 'shooter')) v(u, e, n, r);
insert into enterprise_clients (workspace_id, name, created_by) select ws, 'Priya', 'x' from w;
insert into enterprise_clients (workspace_id, name, created_by) select w2, 'Foreign Client', 'x' from w;
insert into k select 'client', (select id from enterprise_clients where name = 'Priya');
insert into k select 'fclient', (select id from enterprise_clients where name = 'Foreign Client');

-- ===== shoots: who may create them, and the checks on what is saved =====
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ declare ws uuid; v uuid; begin
  select w.ws into ws from w;
  insert into enterprise_events (workspace_id, title, event_type, event_date, start_time, end_time, location, fee, client_id, created_by) values (ws, '  Sharma Wedding  ', 'Wedding', '2030-05-10', '09:00', '13:00', 'Kochi', 150000, (select id from k where name = 'client'), current_setting('request.jwt.claim.sub')) returning id into v;
  insert into k values ('ev1', v); assert (select title from enterprise_events where id = v) = 'Sharma Wedding', 'title tidied';
  insert into enterprise_events (workspace_id, title, event_date, start_time, end_time, created_by) values (ws, 'Evening Reception', '2030-05-10', '18:00', '22:00', current_setting('request.jwt.claim.sub')) returning id into v; insert into k values ('ev_eve', v);
  insert into enterprise_events (workspace_id, title, event_date, start_time, end_time, created_by) values (ws, 'Overlapping Brunch', '2030-05-10', '11:00', '14:00', current_setting('request.jwt.claim.sub')) returning id into v; insert into k values ('ev_over', v);
  insert into enterprise_events (workspace_id, title, event_date, end_date, created_by) values (ws, 'Three-day Festival', '2030-05-09', '2030-05-11', current_setting('request.jwt.claim.sub')) returning id into v; insert into k values ('ev_multi', v);
  insert into enterprise_events (workspace_id, title, event_date, created_by) values (ws, 'Later Shoot', '2030-07-01', current_setting('request.jwt.claim.sub')) returning id into v; insert into k values ('ev_later', v);
  begin insert into enterprise_events (workspace_id, title, event_date, client_id, created_by) values (ws, 'X', '2030-06-01', (select id from k where name = 'fclient'), 'x'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Client not found.', sqlerrm; end;
  begin insert into enterprise_events (workspace_id, title, event_date, lead_id, created_by) values (ws, 'X', '2030-06-01', gen_random_uuid(), 'x'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Lead not found.', sqlerrm; end;
  begin insert into enterprise_events (workspace_id, title, event_date, created_by) values (ws, '   ', '2030-06-01', 'x'); raise exception 'accepted'; exception when check_violation then null; end;
  begin insert into enterprise_events (workspace_id, title, event_date, end_date, created_by) values (ws, 'X', '2030-06-05', '2030-06-01', 'x'); raise exception 'accepted'; exception when check_violation then null; end;
  begin insert into enterprise_events (workspace_id, title, event_date, end_date, created_by) values (ws, 'X', '2030-06-01', '2030-09-01', 'x'); raise exception 'accepted'; exception when check_violation then null; end;
  begin insert into enterprise_events (workspace_id, title, event_date, fee, created_by) values (ws, 'X', '2030-06-01', -5, 'x'); raise exception 'accepted'; exception when check_violation then null; end;
  raise notice 'ok  a manager can add shoots; a foreign client, a blank title, backwards or very long dates and negative fees are refused';
end $$;
reset role;

-- ===== crew roster =====
do $$ begin assert (select count(*) from enterprise_crew c join w on w.ws = c.workspace_id where c.user_id is not null) = 2, 'shooters on the team get a crew card by themselves'; delete from enterprise_crew; end $$;
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ declare ws uuid; v uuid; begin
  select w.ws into ws from w;
  insert into enterprise_crew (workspace_id, name, role, employment_type, payout_rate, payout_basis, skills, city, portfolio_url, user_id) values (ws, 'Sam Shooter', 'photographer', 'freelance', 12000, 'per_event', array['candid', 'drone'], 'Kochi', 'https://sam.example', '66666666-6666-6666-6666-666666666666') returning id into v; insert into k values ('sam', v);
  insert into enterprise_crew (workspace_id, name, role, employment_type, payout_rate, payout_basis, user_id) values (ws, 'Lee Videographer', 'videographer', 'in_house', 15000, 'per_day', '77777777-7777-7777-7777-777777777777') returning id into v; insert into k values ('lee', v);
  insert into enterprise_crew (workspace_id, name, role, employment_type, payout_rate) values (ws, 'Max Vendor', 'drone', 'vendor', 5000) returning id into v; insert into k values ('max', v);
  insert into enterprise_crew (workspace_id, name, active) values (ws, 'Retired Ravi', false) returning id into v; insert into k values ('ravi', v);
  begin insert into enterprise_crew (workspace_id, name, user_id) values (ws, 'Imposter', '33333333-3333-3333-3333-333333333333'); raise exception 'accepted'; exception when others then assert sqlerrm = 'That login is not part of your team.', sqlerrm; end;
  begin insert into enterprise_crew (workspace_id, name, user_id) values (ws, 'Twin Sam', '66666666-6666-6666-6666-666666666666'); raise exception 'accepted'; exception when unique_violation then null; end;
  begin insert into enterprise_crew (workspace_id, name, skills) values (ws, 'Skilled', array['a','b','c','d','e','f','g','h','i','j','k','l','m']); raise exception 'accepted'; exception when others then assert sqlerrm = 'A crew member can have at most 12 skills.', sqlerrm; end;
  begin insert into enterprise_crew (workspace_id, name, portfolio_url) values (ws, 'Insecure', 'http://x.com'); raise exception 'accepted'; exception when others then assert sqlerrm like 'The portfolio link must start with https%', sqlerrm; end;
  begin insert into enterprise_crew (workspace_id, name, payout_rate) values (ws, 'Negative', -1); raise exception 'accepted'; exception when others then assert sqlerrm = 'The payout rate cannot be negative.', sqlerrm; end;
  begin insert into enterprise_crew (workspace_id, name) values (ws, '  '); raise exception 'accepted'; exception when others then assert sqlerrm like 'Please enter a name%', sqlerrm; end;
  raise notice 'ok  crew roster: skills, city and portfolio saved; a login must be on your team and used once; bad skills, links, rates and names refused';
end $$;
-- away dates
do $$ declare ws uuid; begin
  select w.ws into ws from w;
  insert into enterprise_crew_unavailability (workspace_id, crew_id, from_date, to_date, reason, created_by) values (ws, (select id from k where name = 'lee'), '2030-06-10', '2030-06-14', 'Holiday', 'x');
  begin insert into enterprise_crew_unavailability (workspace_id, crew_id, from_date, to_date, created_by) values (ws, (select id from k where name = 'lee'), '2030-06-14', '2030-06-10', 'x'); raise exception 'accepted'; exception when check_violation then null; end;
  begin insert into enterprise_crew_unavailability (workspace_id, crew_id, from_date, to_date, created_by) values (ws, gen_random_uuid(), '2030-06-10', '2030-06-14', 'x'); raise exception 'accepted'; exception when others then assert sqlerrm in ('Crew member not found.') or sqlerrm like '%foreign key%', sqlerrm; end;
  raise notice 'ok  a manager can record days a person is away; backwards dates refused';
end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'sam', false);
do $$ declare ws uuid; begin
  select w.ws into ws from w;
  insert into enterprise_crew_unavailability (workspace_id, crew_id, from_date, to_date, reason, created_by) values (ws, (select id from k where name = 'sam'), '2030-08-01', '2030-08-03', 'Family', current_setting('request.jwt.claim.sub'));
  begin insert into enterprise_crew_unavailability (workspace_id, crew_id, from_date, to_date, created_by) values (ws, (select id from k where name = 'lee'), '2030-08-01', '2030-08-03', 'x'); raise exception 'accepted'; exception when others then assert sqlerrm like '%row-level security%', sqlerrm; end;
  assert (select count(*) from enterprise_crew_unavailability) = 1, 'a crew member sees only their own away days';
  raise notice 'ok  crew can add their own away days, not anyone else''s, and see only their own';
end $$;
reset role;

-- ===== booking crew: clashes are reported first =====
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ declare r jsonb; ev1 uuid; sam uuid; lee uuid; max uuid; a record; begin
  select id into ev1 from k where name = 'ev1'; select id into sam from k where name = 'sam'; select id into lee from k where name = 'lee'; select id into max from k where name = 'max';
  r := enterprise_assign_crew(ev1, sam); assert (r->>'ok')::boolean and jsonb_array_length(r->'conflicts') = 0, 'booked';
  select * into a from enterprise_shoot_assignments where crew_id = sam; assert a.assignment_role = 'photographer' and a.payout_amount = 12000 and a.status = 'invited' and a.payout_status = 'pending' and a.shoot_id = ev1::text, 'role and payout default from the roster';
  insert into k values ('a_sam', a.id);
  r := enterprise_assign_crew(ev1, lee, 'lead videographer', 20000, '2030-05-10 08:00+05:30', ' bring gimbal '); select * into a from enterprise_shoot_assignments where crew_id = lee;
  assert a.assignment_role = 'lead videographer' and a.payout_amount = 20000 and a.notes = 'bring gimbal' and a.call_time is not null, 'custom role, payout, call time and notes'; insert into k values ('a_lee', a.id);
  begin perform enterprise_assign_crew(ev1, sam); raise exception 'accepted'; exception when others then assert sqlerrm = 'Already booked on this shoot in that role.', sqlerrm; end;
  r := enterprise_assign_crew(ev1, max, null, null); assert (r->>'ok')::boolean; assert (select payout_amount from enterprise_shoot_assignments where crew_id = max) = 5000;
  begin perform enterprise_assign_crew(ev1, (select id from k where name = 'ravi')); raise exception 'accepted'; exception when others then assert sqlerrm = 'This person is marked as not active.', sqlerrm; end;
  begin perform enterprise_assign_crew(ev1, gen_random_uuid()); raise exception 'accepted'; exception when others then assert sqlerrm = 'Crew member not found.', sqlerrm; end;
  raise notice 'ok  booking crew: defaults from the roster, custom role/payout/call time, no double booking, inactive people refused';
end $$;
do $$ declare r jsonb; sam uuid; begin
  select id into sam from k where name = 'sam';
  r := enterprise_assign_crew((select id from k where name = 'ev_eve'), sam); assert (r->>'ok')::boolean, 'two single-day shoots with times that do not overlap are fine: ' || r::text;
  r := enterprise_assign_crew((select id from k where name = 'ev_over'), sam); assert not (r->>'ok')::boolean and r->'conflicts'->0->>'title' = 'Sharma Wedding' and r->'conflicts'->0->>'type' = 'shoot', 'overlapping times are reported first';
  assert (select count(*) from enterprise_shoot_assignments where shoot_id = (select id::text from k where name = 'ev_over')) = 0, 'nothing is booked while a clash is waiting for an answer';
  r := enterprise_assign_crew((select id from k where name = 'ev_multi'), sam); assert not (r->>'ok')::boolean and jsonb_array_length(r->'conflicts') = 2, 'a multi-day shoot clashes with every shoot inside it';
  r := enterprise_assign_crew((select id from k where name = 'ev_multi'), sam, null, null, null, null, true); assert (r->>'ok')::boolean and jsonb_array_length(r->'conflicts') = 2, 'booked anyway when you say so, and the clashes are still reported';
  r := enterprise_assign_crew((select id from k where name = 'ev_later'), (select id from k where name = 'lee')); assert (r->>'ok')::boolean, 'a free day books normally';
  r := enterprise_assign_crew((select id from k where name = 'ev_later'), (select id from k where name = 'max'));
  update enterprise_events set event_date = '2030-06-12' where id = (select id from k where name = 'ev_later');
  r := enterprise_assign_crew((select id from k where name = 'ev_later'), (select id from k where name = 'lee')); assert not (r->>'ok')::boolean, 'already booked there';
  raise notice 'ok  clashes: shown before booking, times that do not overlap are allowed, multi-day shoots clash, booking anyway needs a yes';
end $$;
do $$ declare r jsonb; begin
  delete from enterprise_shoot_assignments where crew_id = (select id from k where name = 'lee') and shoot_id = (select id::text from k where name = 'ev_later');
  r := enterprise_assign_crew((select id from k where name = 'ev_later'), (select id from k where name = 'lee')); assert not (r->>'ok')::boolean and r->'conflicts'->0->>'type' = 'away' and r->'conflicts'->0->>'reason' = 'Holiday', 'days away are reported: ' || r::text;
  assert jsonb_array_length(enterprise_crew_conflicts((select id from k where name = 'ev_later'), (select id from k where name = 'lee'))) = 1, 'the clash check can also be asked on its own';
  raise notice 'ok  days away are reported as clashes';
end $$;
do $$ declare r jsonb; begin
  r := enterprise_assign_crew((select id from k where name = 'ev_eve'), (select id from k where name = 'lee')); assert (r->>'ok')::boolean;
  update enterprise_events set status = 'cancelled' where id = (select id from k where name = 'ev_over');
  begin perform enterprise_assign_crew((select id from k where name = 'ev_over'), (select id from k where name = 'sam')); raise exception 'accepted'; exception when others then assert sqlerrm = 'This shoot is cancelled.', sqlerrm; end;
  raise notice 'ok  a cancelled shoot takes no bookings';
end $$;
do $$ declare r jsonb; begin
  insert into enterprise_events (workspace_id, title, event_date, created_by) select ws, 'Free Day', '2030-05-10', 'x' from w;
  update enterprise_shoot_assignments set status = 'declined' where crew_id = (select id from k where name = 'sam');
  r := enterprise_assign_crew((select id from enterprise_events where title = 'Free Day'), (select id from k where name = 'sam')); assert (r->>'ok')::boolean, 'a booking the person declined no longer blocks them: ' || r::text;
  update enterprise_shoot_assignments set status = 'invited' where crew_id = (select id from k where name = 'sam');
  raise notice 'ok  a declined booking does not block the day';
end $$;
reset role;
do $$ begin
  assert (select count(*) from enterprise_notifications where user_id = '66666666-6666-6666-6666-666666666666' and kind = 'assignment' and title = 'You are booked: Sharma Wedding' and link = 'my-shoots.html') = 1, 'the person booked is notified';
  assert (select body from enterprise_notifications where user_id = '66666666-6666-6666-6666-666666666666' and title = 'You are booked: Sharma Wedding') like '10 May 2030 · Kochi', 'with the date and place';
  assert (select count(*) from enterprise_notifications where user_id = '55555555-5555-5555-5555-555555555555' and kind = 'assignment') = 0 and (select count(*) from enterprise_notifications where title like 'You are booked%' and user_id is null) = 0, 'crew without a login get no notification';
  raise notice 'ok  a booked person with a login gets a notification with the date and place';
end $$;

-- ===== only managers book crew =====
set role authenticated; select set_config('request.jwt.claim.sub', :'finance', false);
do $$ begin begin perform enterprise_assign_crew((select id from k where name = 'ev1'), (select id from k where name = 'max'), 'x'); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
  begin perform enterprise_crew_conflicts((select id from k where name = 'ev1'), (select id from k where name = 'max')); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
  begin insert into enterprise_events (workspace_id, title, event_date, created_by) select ws, 'X', '2030-01-01', 'x' from w; raise exception 'accepted'; exception when others then assert sqlerrm like '%row-level security%', sqlerrm; end;
  assert (select count(*) from enterprise_events) = 6, 'finance can see every shoot'; assert (select count(*) from enterprise_crew) = 4 and (select count(*) from enterprise_shoot_assignments) >= 4, 'and the crew roster and bookings, so they can pay people';
  raise notice 'ok  finance can see shoots but cannot book crew or create shoots'; end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'lee', false);
do $$ begin begin perform enterprise_assign_crew((select id from k where name = 'ev1'), (select id from k where name = 'max')); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end; end $$;
reset role;

-- ===== payouts: the right person at each step =====
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ declare a uuid; begin select id into a from k where name = 'a_sam';
  begin perform enterprise_set_payout_status(a, 'paid'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Approve the payout before marking it paid.', sqlerrm; end;
  perform enterprise_set_payout_status(a, 'approved'); assert (select payout_status from enterprise_shoot_assignments where id = a) = 'approved';
  begin perform enterprise_set_payout_status(a, 'paid'); raise exception 'accepted'; exception when others then assert sqlerrm = 'You are not allowed to make that change.', sqlerrm; end;
  begin perform enterprise_set_payout_status(a, 'nonsense'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Unknown payout status.', sqlerrm; end;
  raise notice 'ok  a manager can approve but not pay; paying needs approval first'; end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'finance', false);
do $$ declare a uuid; begin select id into a from k where name = 'a_sam';
  begin perform enterprise_set_payout_status(a, 'cancelled'); raise exception 'accepted'; exception when others then assert sqlerrm = 'You are not allowed to make that change.', sqlerrm; end;
  perform enterprise_set_payout_status(a, 'paid'); assert (select payout_status from enterprise_shoot_assignments where id = a) = 'paid' and (select paid_at from enterprise_shoot_assignments where id = a) is not null, 'paid with a date';
  begin perform enterprise_set_payout_status(a, 'pending'); raise exception 'accepted'; exception when others then assert sqlerrm = 'A paid payout can only be reopened as approved.', sqlerrm; end;
  begin perform enterprise_set_payout_status(a, 'approved'); raise exception 'accepted'; exception when others then assert sqlerrm = 'You are not allowed to make that change.', sqlerrm; end;
  raise notice 'ok  finance can pay an approved payout (not cancel); a paid payout cannot be undone by finance'; end $$;
reset role;
do $$ begin assert (select count(*) from enterprise_notifications where user_id = '66666666-6666-6666-6666-666666666666' and title = 'Payout sent: ₹12,000') = 1, 'the person is told when they are paid'; raise notice 'ok  the person is told when their payout is sent'; end $$;
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
do $$ declare a uuid; begin select id into a from k where name = 'a_sam'; perform enterprise_set_payout_status(a, 'approved'); assert (select paid_at from enterprise_shoot_assignments where id = a) is null, 'reopened';
  select id into a from k where name = 'a_lee'; perform enterprise_set_payout_status(a, 'cancelled'); perform enterprise_set_payout_status(a, 'pending'); raise notice 'ok  the owner can reopen a paid payout, and cancel or restore one'; end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'sam', false);
do $$ begin begin perform enterprise_set_payout_status((select id from k where name = 'a_sam'), 'paid'); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end; raise notice 'ok  crew cannot change payouts'; end $$;
reset role;

-- ===== crew replies =====
set role authenticated; select set_config('request.jwt.claim.sub', :'sam', false);
do $$ declare a uuid; begin select id into a from k where name = 'a_sam';
  perform enterprise_respond_assignment(a, 'confirmed'); assert (select status from enterprise_shoot_assignments where id = a) = 'confirmed' and (select responded_at from enterprise_shoot_assignments where id = a) is not null;
  begin perform enterprise_respond_assignment(a, 'maybe'); raise exception 'accepted'; exception when others then assert sqlerrm = 'Reply with confirmed or declined.', sqlerrm; end;
  begin perform enterprise_respond_assignment((select id from k where name = 'a_lee'), 'confirmed'); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
  perform enterprise_respond_assignment(a, 'declined'); assert (select payout_status from enterprise_shoot_assignments where id = a) = 'cancelled', 'declining cancels the payout';
  perform enterprise_respond_assignment(a, 'confirmed'); assert (select payout_status from enterprise_shoot_assignments where id = a) = 'pending', 'confirming again restores it';
  raise notice 'ok  a crew member confirms or declines their own booking only; declining cancels the payout, confirming restores it'; end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'lee', false);
do $$ begin begin perform enterprise_respond_assignment((select id from k where name = 'a_sam'), 'declined'); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end; raise notice 'ok  one crew member cannot answer for another'; end $$;
reset role;
do $$ begin
  assert (select count(*) from enterprise_notifications where user_id is null and title like 'Sam Shooter confirmed Sharma Wedding') = 2 and (select count(*) from enterprise_notifications where user_id is null and title like 'Sam Shooter declined Sharma Wedding') = 1 and (select link from enterprise_notifications where title like 'Sam Shooter declined%') = 'shoots.html?id=' || (select id from k where name = 'ev1'), 'the team is told, with a link to the shoot';
  update enterprise_shoot_assignments set payout_status = 'paid' where id = (select id from k where name = 'a_sam');
  raise notice 'ok  the team is told when someone confirms or declines';
end $$;
set role authenticated; select set_config('request.jwt.claim.sub', :'sam', false);
do $$ begin begin perform enterprise_respond_assignment((select id from k where name = 'a_sam'), 'declined'); raise exception 'accepted'; exception when others then assert sqlerrm like 'This booking has already been paid%', sqlerrm; end; raise notice 'ok  a paid booking can no longer be changed by the crew'; end $$;
reset role;
update enterprise_shoot_assignments set payout_status = 'pending' where id = (select id from k where name = 'a_sam');

-- ===== who can see what =====
set role authenticated; select set_config('request.jwt.claim.sub', :'sam', false);
do $$ declare ws uuid; mine jsonb; item jsonb; begin
  select w.ws into ws from w;
  assert (select count(*) from enterprise_events) = 0, 'a crew member cannot read the shoots table (it holds the booking fee)';
  assert (select count(*) from enterprise_shoot_assignments where crew_id <> (select id from k where name = 'sam')) = 0 and (select count(*) from enterprise_shoot_assignments) >= 1, 'only their own bookings, never a colleague''s payout';
  assert (select count(*) from enterprise_crew) = 1 and (select name from enterprise_crew) = 'Sam Shooter', 'their own crew card only';
  assert (select count(*) from enterprise_clients) = 0 and (select count(*) from enterprise_invoices) = 0, 'no clients or invoices';
  begin update enterprise_events set title = 'hacked' where true; end; assert (select count(*) from enterprise_events where title = 'hacked') = 0;
  mine := enterprise_my_shoots(ws); item := (select x from jsonb_array_elements(mine) x where x->>'title' = 'Sharma Wedding');
  assert item is not null and item->>'role' = 'photographer' and (item->>'payout')::numeric = 12000 and item->>'location' = 'Kochi', 'my shoots lists their bookings: ' || mine::text;
  assert jsonb_array_length(item->'team') = 2 and (select count(*) from jsonb_array_elements(item->'team') t where t->>'name' in ('Lee Videographer', 'Max Vendor')) = 2, 'and who else is on the shoot';
  assert not (item::text like '%fee%') and not ((item->'team')::text like '%payout%') and not (item::text like '%client%'), 'no fee, no client, and no one else''s pay';
  assert not exists (select 1 from jsonb_array_elements(mine) x where x->>'title' = 'Later Shoot'), 'only shoots they are booked on';
  raise notice 'ok  a crew member sees only their own bookings and pay, their own crew card, and a safe view of their shoots and team';
end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'lee', false);
do $$ declare ws uuid; begin select w.ws into ws from w; assert (select count(*) from enterprise_shoot_assignments) >= 1 and (select count(*) from enterprise_shoot_assignments where crew_id <> (select id from k where name = 'lee')) = 0, 'Lee sees only Lee''s bookings'; assert not exists (select 1 from jsonb_array_elements(enterprise_my_shoots(ws)) x where x->>'title' = 'Free Day'), 'and only his shoots'; raise notice 'ok  each crew member sees only their own'; end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'outsider', false);
do $$ begin assert (select count(*) from enterprise_events) = 0 and (select count(*) from enterprise_crew) = 0 and (select count(*) from enterprise_shoot_assignments) = 0 and (select count(*) from enterprise_crew_unavailability) = 0, 'another company sees nothing';
  begin perform enterprise_assign_crew((select id from k where name = 'ev1'), (select id from k where name = 'max')); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
  begin perform enterprise_my_shoots((select ws from w)); raise exception 'accepted'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
  raise notice 'ok  another company sees nothing, cannot book your crew and cannot read your team''s shoots'; end $$;
reset role;

-- ===== cancelling and deleting =====
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ begin
  update enterprise_events set status = 'cancelled' where id = (select id from k where name = 'ev1');
  update enterprise_events set status = 'cancelled' where id = (select id from k where name = 'ev1');
  raise notice 'ok  cancelling a shoot works (and cancelling it twice does nothing more)';
end $$;
reset role;
do $$ begin
  assert (select count(*) from enterprise_notifications where user_id = '66666666-6666-6666-6666-666666666666' and title = 'Shoot cancelled: Sharma Wedding') = 1 and (select count(*) from enterprise_notifications where user_id = '77777777-7777-7777-7777-777777777777' and title = 'Shoot cancelled: Sharma Wedding') = 1, 'each booked person with a login is told once';
  assert (select count(*) from enterprise_notifications where title = 'Shoot cancelled: Sharma Wedding') = 2, 'and nobody else (Max has no login, so no notification)';
  raise notice 'ok  cancelling a shoot notifies the crew booked on it';
end $$;
set role authenticated; select set_config('request.jwt.claim.sub', :'manager', false);
do $$ declare id1 uuid; begin select id into id1 from k where name = 'ev1';
  delete from enterprise_events where id = id1; assert (select count(*) from enterprise_shoot_assignments where shoot_id = id1::text) = 0, 'deleting a shoot clears its bookings';
  begin insert into enterprise_shoot_assignments (workspace_id, shoot_id, crew_id, created_by) select ws, gen_random_uuid()::text, (select id from k where name = 'max'), 'x' from w; raise exception 'accepted'; exception when others then assert sqlerrm = 'Shoot not found.', sqlerrm; end;
  raise notice 'ok  deleting a shoot clears its bookings, and a booking cannot point at a shoot that does not exist';
end $$;
reset role;
\echo ALL CREW CHECKS PASSED
