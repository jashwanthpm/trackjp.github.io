-- Sakkhi Enterprise Stage 2: invoicing. Safe to run more than once. Needs foundation v2.

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'enterprise_workspaces' and column_name = 'invoice_prefix') then
    raise exception 'Apply the Enterprise foundation v2 migration first.';
  end if;
end $$;

-- 1. New columns
alter table public.enterprise_workspaces add column if not exists invoice_counter integer not null default 0;
alter table public.enterprise_clients add column if not exists gstin text;
alter table public.enterprise_invoices
  add column if not exists discount numeric(12,2) not null default 0,
  add column if not exists tax_rate numeric(5,2) not null default 0,
  add column if not exists notes text,
  add column if not exists share_token text,
  add column if not exists sent_at timestamptz;
update public.enterprise_invoices set share_token = encode(gen_random_bytes(12), 'hex') where share_token is null;
alter table public.enterprise_invoices alter column share_token set default encode(gen_random_bytes(12), 'hex');
alter table public.enterprise_invoices alter column share_token set not null;
create unique index if not exists enterprise_invoices_share_token_key on public.enterprise_invoices (share_token);
create index if not exists enterprise_invoices_ws_status_due_idx on public.enterprise_invoices (workspace_id, status, due_date);
create index if not exists enterprise_invoice_payments_invoice_idx on public.enterprise_invoice_payments (invoice_id);

-- 2. Rupee formatting with Indian digit grouping (1,50,000), used in notifications.
create or replace function private.enterprise_inr(n numeric) returns text language plpgsql immutable as $$
declare s text := trunc(abs(n))::bigint::text; res text;
begin
  if length(s) <= 3 then res := s;
  else res := regexp_replace(left(s, length(s) - 3), '(\d)(?=(\d\d)+$)', '\1,', 'g') || ',' || right(s, 3); end if;
  return case when n < 0 then '-' else '' end || '₹' || res ||
         case when abs(n) <> trunc(abs(n)) then '.' || lpad(round((abs(n) - trunc(abs(n))) * 100)::int::text, 2, '0') else '' end;
end $$;

-- 3. Invoice totals are always calculated here, never trusted from the browser.
create or replace function private.enterprise_invoice_totals() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare e jsonb; sub numeric := 0; q numeric; r numeric; taxable numeric;
begin
  if new.items is null or jsonb_typeof(new.items) <> 'array' then new.items := '[]'::jsonb; end if;
  if jsonb_array_length(new.items) > 100 then raise exception 'An invoice can have at most 100 line items.'; end if;
  for e in select * from jsonb_array_elements(new.items) loop
    begin
      q := coalesce(nullif(btrim(e->>'qty'), ''), '0')::numeric;
      r := coalesce(nullif(btrim(e->>'rate'), ''), '0')::numeric;
    exception when others then raise exception 'Invoice line items are not valid.'; end;
    if q < 0 or r < 0 or q > 100000 or r > 100000000 then raise exception 'Invoice line items are not valid.'; end if;
    sub := sub + round(q * r, 2);
  end loop;
  new.discount := coalesce(new.discount, 0);
  new.tax_rate := coalesce(new.tax_rate, 0);
  new.amount_paid := coalesce(new.amount_paid, 0);
  if new.discount < 0 or new.discount > sub then raise exception 'Discount cannot be more than the invoice subtotal.'; end if;
  if new.tax_rate < 0 or new.tax_rate > 100 then raise exception 'Tax rate must be between 0 and 100.'; end if;
  taxable := sub - new.discount;
  new.subtotal := sub;
  new.tax := round(taxable * new.tax_rate / 100, 2);
  new.total := taxable + new.tax;

  if new.status = 'void' and new.amount_paid > 0 then raise exception 'Remove the recorded payments before voiding this invoice.'; end if;
  if new.status in ('issued', 'part_paid', 'paid', 'overdue') then
    if new.total < new.amount_paid then raise exception 'The total cannot be lower than the payments already received (%).', new.amount_paid; end if;
    new.status := case when new.total > 0 and new.amount_paid >= new.total then 'paid' when new.amount_paid > 0 then 'part_paid' else 'issued' end;
    if new.issued_at is null then new.issued_at := now(); end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists enterprise_invoice_totals on public.enterprise_invoices;
create trigger enterprise_invoice_totals before insert or update on public.enterprise_invoices
  for each row execute function private.enterprise_invoice_totals();

-- 4. Payments: guard, then keep the invoice's paid amount and status in step (also when a payment is edited or removed).
create or replace function private.enterprise_payment_guard() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare s text; w uuid;
begin
  -- Permission first, so someone who is not allowed to record payments learns nothing about the invoice.
  if not private.enterprise_has_workspace_role(new.workspace_id, array['owner', 'admin', 'manager', 'finance']) then
    raise exception 'new row violates row-level security policy for table "enterprise_invoice_payments"' using errcode = '42501';
  end if;
  select status, workspace_id into s, w from public.enterprise_invoices where id = new.invoice_id;
  if not found or w <> new.workspace_id then raise exception 'Invoice not found.'; end if;
  if s = 'draft' then raise exception 'Issue the invoice before recording a payment.'; end if;
  if s = 'void' then raise exception 'This invoice is void.'; end if;
  return new;
end $$;

create or replace function private.enterprise_payment_sync() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare ids uuid[] := array[]::uuid[]; i uuid; inv public.enterprise_invoices;
begin
  if tg_op in ('INSERT', 'UPDATE') then ids := ids || new.invoice_id; end if;
  if tg_op in ('UPDATE', 'DELETE') then ids := ids || old.invoice_id; end if;
  foreach i in array ids loop
    update public.enterprise_invoices set amount_paid = (select coalesce(sum(amount), 0) from public.enterprise_invoice_payments where invoice_id = i) where id = i;
  end loop;
  if tg_op = 'INSERT' then
    select * into inv from public.enterprise_invoices where id = new.invoice_id;
    insert into public.enterprise_notifications (workspace_id, kind, title, body, link, entity_type, entity_id)
    values (new.workspace_id, 'invoice', 'Payment received for ' || inv.invoice_number,
            private.enterprise_inr(new.amount) || coalesce(' via ' || nullif(new.method, ''), ''), 'invoices.html?id=' || inv.id, 'invoice', inv.id);
  end if;
  return null;
end $$;

drop trigger if exists enterprise_payment_guard on public.enterprise_invoice_payments;
create trigger enterprise_payment_guard before insert on public.enterprise_invoice_payments
  for each row execute function private.enterprise_payment_guard();
drop trigger if exists enterprise_payment_sync on public.enterprise_invoice_payments;
create trigger enterprise_payment_sync after insert or update or delete on public.enterprise_invoice_payments
  for each row execute function private.enterprise_payment_sync();

-- 5. Numbering: INV-0001, INV-0002 ... (prefix is set in invoice settings). Never repeats a number already in use.
create or replace function public.enterprise_next_invoice_number(p_workspace_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare pre text; n integer; cand text;
begin
  if auth.uid() is null or not private.enterprise_has_workspace_role(p_workspace_id, array['owner', 'admin', 'manager', 'finance']) then raise exception 'not allowed'; end if;
  loop
    update public.enterprise_workspaces set invoice_counter = invoice_counter + 1 where id = p_workspace_id returning invoice_prefix, invoice_counter into pre, n;
    if not found then raise exception 'Workspace not found.'; end if;
    cand := coalesce(nullif(btrim(pre), ''), 'INV') || '-' || lpad(n::text, 4, '0');
    exit when not exists (select 1 from public.enterprise_invoices where workspace_id = p_workspace_id and invoice_number = cand);
  end loop;
  return cand;
end $$;
revoke all on function public.enterprise_next_invoice_number(uuid) from public, anon;
grant execute on function public.enterprise_next_invoice_number(uuid) to authenticated;

-- 6. The link a client opens to view (and print / save as PDF) their invoice. Drafts are never visible.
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
      'subtotal', i.subtotal, 'discount', i.discount, 'tax_rate', i.tax_rate, 'tax', i.tax, 'total', i.total, 'amount_paid', i.amount_paid, 'terms', i.terms, 'notes', i.notes),
    'studio', jsonb_build_object('name', w.name, 'phone', w.phone, 'email', w.email, 'address', w.address, 'gstin', w.gstin, 'logo', w.logo_url, 'currency', w.currency, 'bank', w.bank_details),
    'client', case when c.id is null then null else jsonb_build_object('name', c.name, 'contact', c.contact_name, 'address', c.address, 'gstin', c.gstin) end,
    'payments', coalesce((select jsonb_agg(jsonb_build_object('amount', p.amount, 'paid_at', p.paid_at, 'method', p.method) order by p.paid_at)
                          from public.enterprise_invoice_payments p where p.invoice_id = i.id), '[]'::jsonb));
end $$;
revoke all on function public.enterprise_get_public_invoice(text) from public;
grant execute on function public.enterprise_get_public_invoice(text) to anon, authenticated;
