\set ON_ERROR_STOP on
\set owner '11111111-1111-1111-1111-111111111111'
\set shooter '22222222-2222-2222-2222-222222222222'
\set outsider '33333333-3333-3333-3333-333333333333'
\set finance '44444444-4444-4444-4444-444444444444'

truncate enterprise_workspaces cascade;
truncate auth.users;
insert into auth.users (id, email, raw_user_meta_data) values
  (:'owner', 'owner@acme.com', '{"full_name":"Olivia Owner"}'), (:'shooter', 's@x.com', '{}'), (:'finance', 'f@x.com', '{}'), (:'outsider', 'out@x.com', '{"full_name":"Other Owner"}');
create temp table t(ws uuid, w2 uuid, c uuid, inv uuid, inv2 uuid, tok text);
grant all on t to anon, authenticated;

set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
insert into t(ws) select enterprise_create_workspace('Acme Weddings');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'outsider', false);
update t set w2 = enterprise_create_workspace('Other Co');
reset role;
insert into enterprise_workspace_members (workspace_id, user_id, email, display_name, role, status) select ws, :'finance', 'f@x.com', 'Fin Ance', 'finance', 'active' from t;
insert into enterprise_workspace_members (workspace_id, user_id, email, display_name, role, status) select ws, :'shooter', 's@x.com', 'Sam', 'shooter', 'active' from t;

-- ===== rupee formatting =====
do $$ begin
  assert private.enterprise_inr(150000) = '₹1,50,000', private.enterprise_inr(150000);
  assert private.enterprise_inr(999) = '₹999' and private.enterprise_inr(0) = '₹0' and private.enterprise_inr(1234567.5) = '₹12,34,567.50' and private.enterprise_inr(100000) = '₹1,00,000' and private.enterprise_inr(10000000) = '₹1,00,00,000', 'grouping';
  raise notice 'ok  rupee amounts use Indian grouping (₹1,50,000)';
end $$;

-- ===== invoice numbers =====
set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
do $$ declare w uuid; a text; b text; n text; begin
  select ws into w from t;
  a := enterprise_next_invoice_number(w); b := enterprise_next_invoice_number(w);
  assert a = 'INV-0001' and b = 'INV-0002', a || ' ' || b;
  insert into enterprise_invoices (workspace_id, invoice_number, status, created_by) values (w, 'INV-0003', 'draft', 'x');
  n := enterprise_next_invoice_number(w); assert n = 'INV-0004', 'skips a number already used: ' || n;
  update enterprise_workspaces set invoice_prefix = 'ACM' where id = w;
  n := enterprise_next_invoice_number(w); assert n = 'ACM-0005', 'new prefix: ' || n;
  raise notice 'ok  numbers count up, skip ones already used, and follow the prefix';
end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'shooter', false);
do $$ begin begin perform enterprise_next_invoice_number((select ws from t)); raise exception 'shooter got a number'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end; end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'outsider', false);
do $$ begin begin perform enterprise_next_invoice_number((select ws from t)); raise exception 'outsider got a number'; exception when others then assert sqlerrm = 'not allowed', sqlerrm; end;
  raise notice 'ok  a shooter or another company cannot generate invoice numbers'; end $$;
reset role;

-- ===== totals are calculated by the database =====
set role authenticated; select set_config('request.jwt.claim.sub', :'finance', false);
do $$ declare w uuid; cid uuid; r record; big jsonb; begin
  select ws into w from t;
  insert into enterprise_clients (workspace_id, name, address, created_by) values (w, 'Priya Nair', 'Kochi', current_setting('request.jwt.claim.sub')) returning id into cid;
  update t set c = cid;
  insert into enterprise_invoices (workspace_id, client_id, invoice_number, status, items, discount, tax_rate, total, subtotal, created_by)
  values (w, cid, 'T-1', 'draft', '[{"description":"Wedding","qty":1,"rate":100000},{"description":"Album","qty":2,"rate":7500.5}]', 5000, 18, 999, 1, current_setting('request.jwt.claim.sub')) returning * into r;
  update t set inv = r.id;
  assert r.subtotal = 115001.00 and r.tax = 19800.18 and r.total = 129801.18 and r.discount = 5000, 'subtotal ' || r.subtotal || ' tax ' || r.tax || ' total ' || r.total;
  raise notice 'ok  totals computed from the items (115001 - 5000 discount + 18%% GST = %); a total typed by the browser is ignored', r.total;

  begin insert into enterprise_invoices (workspace_id, invoice_number, status, items, discount, created_by) values (w, 'T-2', 'draft', '[{"qty":1,"rate":100}]', 500, 'x'); raise exception 'accepted'; exception when others then assert sqlerrm like 'Discount cannot be more%', sqlerrm; end;
  begin insert into enterprise_invoices (workspace_id, invoice_number, status, items, created_by) values (w, 'T-3', 'draft', '[{"qty":-1,"rate":100}]', 'x'); raise exception 'accepted'; exception when others then assert sqlerrm like 'Invoice line items are not valid%', sqlerrm; end;
  begin insert into enterprise_invoices (workspace_id, invoice_number, status, items, created_by) values (w, 'T-4', 'draft', '[{"qty":"abc","rate":100}]', 'x'); raise exception 'accepted'; exception when others then assert sqlerrm like 'Invoice line items are not valid%', sqlerrm; end;
  begin insert into enterprise_invoices (workspace_id, invoice_number, status, items, tax_rate, created_by) values (w, 'T-5', 'draft', '[{"qty":1,"rate":100}]', 120, 'x'); raise exception 'accepted'; exception when others then assert sqlerrm like 'Tax rate must be%', sqlerrm; end;
  select jsonb_agg(jsonb_build_object('description', 'x', 'qty', 1, 'rate', 1)) into big from generate_series(1, 101);
  begin insert into enterprise_invoices (workspace_id, invoice_number, status, items, created_by) values (w, 'T-6', 'draft', big, 'x'); raise exception 'accepted'; exception when others then assert sqlerrm like 'An invoice can have at most 100%', sqlerrm; end;
  raise notice 'ok  bad discounts, negative or non-numeric quantities, tax over 100%% and 100+ lines are all refused';
end $$;

-- ===== payments and statuses =====
do $$ declare w uuid; i uuid; n record; inv record; me text := current_setting('request.jwt.claim.sub'); begin
  select ws, t.inv into w, i from t;
  begin insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, method, recorded_by) values (w, i, 100, 'UPI', me); raise exception 'accepted'; exception when others then assert sqlerrm like 'Issue the invoice before%', sqlerrm; end;
  update enterprise_invoices set status = 'issued' where id = i;
  select * into inv from enterprise_invoices where id = i; assert inv.status = 'issued' and inv.issued_at is not null, 'issuing stamps the date';
  insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, method, recorded_by) values (w, i, 50000, 'UPI', me);
  select * into inv from enterprise_invoices where id = i; assert inv.amount_paid = 50000 and inv.status = 'part_paid', 'part paid: ' || inv.status;
  select * into n from enterprise_notifications where kind = 'invoice' and entity_id = i;
  assert n.title = 'Payment received for T-1' and n.body = '₹50,000 via UPI' and n.link = 'invoices.html?id=' || i, 'notification: ' || coalesce(n.title, 'none') || ' / ' || coalesce(n.body, '');
  insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, method, recorded_by) values (w, i, 79801.18, 'Bank transfer', me);
  select * into inv from enterprise_invoices where id = i; assert inv.amount_paid = 129801.18 and inv.status = 'paid', 'paid: ' || inv.status;
  raise notice 'ok  draft -> issued -> part_paid -> paid follows the payments; payment alert says "%"', n.body;
end $$;

do $$ declare k int; begin
  delete from enterprise_invoice_payments where method = 'Bank transfer'; get diagnostics k = row_count;
  assert k = 0, 'finance must not be able to delete payments';
  raise notice 'ok  finance can record payments but cannot delete them';
end $$;
reset role;

set role authenticated; select set_config('request.jwt.claim.sub', :'owner', false);
do $$ declare i uuid; inv record; me text := current_setting('request.jwt.claim.sub'); begin
  select t.inv into i from t;
  delete from enterprise_invoice_payments where method = 'Bank transfer';
  select * into inv from enterprise_invoices where id = i; assert inv.amount_paid = 50000 and inv.status = 'part_paid', 'back to part paid: ' || inv.status;
  raise notice 'ok  removing a payment puts the invoice back to part paid';
  begin update enterprise_invoices set items = '[{"qty":1,"rate":1000}]', discount = 0, tax_rate = 0 where id = i; raise exception 'accepted'; exception when others then assert sqlerrm like 'The total cannot be lower than the payments%', sqlerrm; end;
  update enterprise_invoices set items = '[{"description":"x","qty":1,"rate":200000}]', discount = 0, tax_rate = 0 where id = i;
  select * into inv from enterprise_invoices where id = i; assert inv.total = 200000 and inv.status = 'part_paid';
  insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, recorded_by) select ws, i, 150000, me from t;
  select * into inv from enterprise_invoices where id = i; assert inv.status = 'paid', 'fully paid';
  update enterprise_invoices set items = '[{"description":"x","qty":1,"rate":300000}]' where id = i;
  select * into inv from enterprise_invoices where id = i; assert inv.status = 'part_paid' and inv.total = 300000, 'raising the total reopens it: ' || inv.status;
  raise notice 'ok  editing an invoice: cannot go below what is paid; raising it reopens a paid invoice';
  begin update enterprise_invoices set status = 'void' where id = i; raise exception 'accepted'; exception when others then assert sqlerrm like 'Remove the recorded payments%', sqlerrm; end;
  delete from enterprise_invoice_payments where invoice_id = i;
  select * into inv from enterprise_invoices where id = i; assert inv.amount_paid = 0 and inv.status = 'issued';
  update enterprise_invoices set status = 'void' where id = i;
  begin insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, recorded_by) select ws, i, 10, 'x' from t; raise exception 'accepted'; exception when others then assert sqlerrm = 'This invoice is void.', sqlerrm; end;
  raise notice 'ok  a paid invoice cannot be voided until payments are removed; a void invoice takes no payments';
end $$;
reset role;

-- ===== one company can never touch another company's invoice =====
insert into enterprise_invoices (workspace_id, invoice_number, status, created_by) select w2, 'X-1', 'issued', 'x' from t;
update t set inv2 = (select id from enterprise_invoices where invoice_number = 'X-1');
set role authenticated; select set_config('request.jwt.claim.sub', :'finance', false);
do $$ begin
  begin insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, recorded_by) select ws, inv2, 5, 'x' from t; raise exception 'accepted'; exception when others then assert sqlerrm = 'Invoice not found.', sqlerrm; end;
  assert (select count(*) from enterprise_invoices where invoice_number = 'X-1') = 0, 'cannot even see the other company''s invoice';
  raise notice 'ok  a payment cannot be attached to another company''s invoice';
end $$;
reset role;

-- ===== the public invoice link =====
do $$ declare w uuid; c uuid; begin
  select ws, t.c into w, c from t;
  insert into enterprise_invoices (workspace_id, client_id, invoice_number, status, items, tax_rate, created_by) values (w, c, 'P-1', 'issued', '[{"description":"Shoot","qty":1,"rate":1000}]', 18, 'x');
  insert into enterprise_invoices (workspace_id, client_id, invoice_number, status, items, created_by) values (w, c, 'P-DRAFT', 'draft', '[]', 'x');
  insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, method, recorded_by) select w, id, 100, 'Cash', 'x' from enterprise_invoices where invoice_number = 'P-1';
  update enterprise_workspaces set phone = '+91 99999 00000', bank_details = '{"upi":"acme@upi"}' where id = w;
end $$;
create temp table toks as select (select share_token from enterprise_invoices where invoice_number = 'P-1') as t1, (select share_token from enterprise_invoices where invoice_number = 'P-DRAFT') as td, (select share_token from enterprise_invoices where invoice_number = 'T-1') as tv;
grant all on toks to anon;
set role anon; select set_config('request.jwt.claim.sub', '', false);
do $$ declare r jsonb; k record; begin
  select * into k from toks;
  r := enterprise_get_public_invoice(k.t1);
  assert r->'invoice'->>'number' = 'P-1' and (r->'invoice'->>'total')::numeric = 1180 and r->'studio'->>'name' = 'Acme Weddings' and r->'studio'->'bank'->>'upi' = 'acme@upi', 'public data';
  assert r->'client'->>'name' = 'Priya Nair' and not (r->'client' ? 'email') and not (r->'client' ? 'phone'), 'client contact details are not exposed';
  assert jsonb_array_length(r->'payments') = 1 and not (r::text like '%workspace_id%') and not (r::text like '%created_by%') and not (r::text like '%recorded_by%'), 'no internal ids';
  assert enterprise_get_public_invoice(k.td) is null, 'drafts are not public';
  assert enterprise_get_public_invoice('nope') is null and enterprise_get_public_invoice(repeat('a', 24)) is null, 'unknown token';
  assert enterprise_get_public_invoice(k.tv)->'invoice'->>'status' = 'void', 'a void invoice shows as void';
  raise notice 'ok  public invoice link: shows the invoice, hides drafts and contact details, unknown links return nothing';
end $$;
do $$ begin begin perform count(*) from enterprise_invoices; raise exception 'anon read invoices'; exception when insufficient_privilege then raise notice 'ok  anonymous visitors cannot read invoices directly'; end; end $$;
reset role;

-- ===== who can see money =====
set role authenticated; select set_config('request.jwt.claim.sub', :'shooter', false);
do $$ begin
  assert (select count(*) from enterprise_invoices) = 0 and (select count(*) from enterprise_invoice_payments) = 0 and (select count(*) from enterprise_clients) = 0, 'shooter sees no money';
  begin insert into enterprise_invoice_payments (workspace_id, invoice_id, amount, recorded_by) select ws, inv, 1, 'x' from t; raise exception 'accepted'; exception when others then assert sqlerrm like '%row-level security%', sqlerrm; end;
  raise notice 'ok  a shooter sees no invoices, payments or clients and cannot record payments';
end $$;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', :'finance', false);
do $$ begin assert (select count(*) from enterprise_invoices) >= 3 and (select count(*) from enterprise_clients) = 1, 'finance sees the books'; raise notice 'ok  finance sees invoices and clients'; end $$;
reset role;
\echo ALL INVOICING CHECKS PASSED
