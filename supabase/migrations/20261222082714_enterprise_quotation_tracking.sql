-- Quotation list, revisions, client links and "view your quotation" from the invoice link.
-- Needs the CRM operations update (enterprise_quotes) and the invoicing v3 update. Safe to run more than once.
alter table public.enterprise_quotes
  add column if not exists data jsonb,
  add column if not exists token text,
  add column if not exists version int not null default 1,
  add column if not exists thread_id uuid,
  add column if not exists parent_id uuid references public.enterprise_quotes(id) on delete set null,
  add column if not exists sent_at timestamptz,
  add column if not exists viewed_at timestamptz;
create unique index if not exists enterprise_quotes_token_key on public.enterprise_quotes (token);
create index if not exists enterprise_quotes_thread_idx on public.enterprise_quotes (workspace_id, thread_id, version);
alter table public.enterprise_quotes drop constraint if exists enterprise_quotes_status_check;
alter table public.enterprise_quotes add constraint enterprise_quotes_status_check
  check (status in ('draft','sent','viewed','approved','rejected','expired','converted','revised'));

-- Bring over quotations saved on enquiries by the earlier version.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'enterprise_leads' and column_name = 'quote') then
    insert into public.enterprise_quotes (id, workspace_id, lead_id, client_id, quote_number, title, status, thread_id, token, data, total, subtotal, created_by)
    select g.id, l.workspace_id, l.id, l.client_id, 'Q-' || upper(substr(g.id::text, 1, 6)), coalesce(nullif(l.quote->>'name', ''), 'Quotation'), 'draft', g.id,
           coalesce(nullif(l.quote->>'token', ''), encode(gen_random_bytes(16), 'hex')), l.quote,
           greatest(0, coalesce(nullif(l.quote->>'price', '')::numeric, 0) - coalesce(nullif(l.quote->>'discount', '')::numeric, 0)),
           greatest(0, coalesce(nullif(l.quote->>'price', '')::numeric, 0) - coalesce(nullif(l.quote->>'discount', '')::numeric, 0)), 'migration'
    from public.enterprise_leads l cross join lateral (select gen_random_uuid() as id) g
    where l.quote is not null and not exists (select 1 from public.enterprise_quotes q where q.lead_id = l.id);
  end if;
end $$;

-- A client opens their quotation with the unguessable link. Opening it marks it as viewed.
create or replace function public.enterprise_get_quote(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q public.enterprise_quotes; w public.enterprise_workspaces; latest text;
begin
  if length(coalesce(p_token, '')) <> 32 then return null; end if;
  select * into q from public.enterprise_quotes where token = p_token and data is not null;
  if not found then return null; end if;
  if q.status = 'sent' then update public.enterprise_quotes set status = 'viewed', viewed_at = now() where id = q.id; q.status := 'viewed'; end if;
  select * into w from public.enterprise_workspaces where id = q.workspace_id;
  select t.token into latest from public.enterprise_quotes t where t.workspace_id = q.workspace_id and t.thread_id = q.thread_id and t.data is not null order by t.version desc limit 1;
  return jsonb_build_object('quote', q.data, 'version', q.version, 'status', q.status, 'latest_token', latest,
    'studio', jsonb_build_object('name', w.name, 'logo', w.logo_url, 'phone', w.phone, 'email', w.email, 'address', w.address, 'currency', w.currency));
end $$;
revoke all on function public.enterprise_get_quote(text) from public;
grant execute on function public.enterprise_get_quote(text) to anon, authenticated;

-- The invoice link also carries the quotation it came from.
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
    'quote_token', (select q.token from public.enterprise_quotes q where q.id = i.quote_id and q.data is not null),
    'quote', (select q.data - 'bank' - 'phone' from public.enterprise_quotes q where q.id = i.quote_id and q.data is not null),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('amount', p.amount, 'paid_at', p.paid_at, 'method', p.method) order by p.paid_at)
                          from public.enterprise_invoice_payments p where p.invoice_id = i.id), '[]'::jsonb));
end $$;
revoke all on function public.enterprise_get_public_invoice(text) from public;
grant execute on function public.enterprise_get_public_invoice(text) to anon, authenticated;
