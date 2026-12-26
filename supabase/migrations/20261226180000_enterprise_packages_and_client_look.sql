-- Sakkhi Enterprise: packages with their own client link, and one look (style and colour) for everything clients open.
-- Safe to run more than once.

-- 1. One look for every client page
alter table public.enterprise_workspaces
  add column if not exists client_style text not null default 'elegant' check (client_style in ('elegant', 'modern', 'light')),
  add column if not exists client_color text not null default 'gold' check (client_color in ('gold', 'rose', 'emerald', 'sky', 'violet'));
-- A colour already chosen for the enquiry form becomes the company's colour.
update public.enterprise_workspaces w set client_color = f.config->>'accent' from public.enterprise_inquiry_forms f
  where f.workspace_id = w.id and w.client_color = 'gold' and f.config->>'accent' in ('rose', 'emerald', 'sky', 'violet');

-- 2. Packages
create table if not exists public.enterprise_packages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  category text check (length(category) <= 40),
  tagline text check (length(tagline) <= 160),
  price numeric not null default 0 check (price >= 0 and price < 1000000000),   -- 0: price on request
  includes text not null default '' check (length(includes) <= 3000),           -- one line for each thing they get
  events jsonb not null default '[]'::jsonb check (jsonb_typeof(events) = 'array' and pg_column_size(events) < 20000),
  cover_url text check (cover_url ~ '^https://' and length(cover_url) <= 500),
  popular boolean not null default false,
  visible boolean not null default true,
  sort_order int not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists enterprise_packages_ws_idx on public.enterprise_packages (workspace_id, sort_order);
alter table public.enterprise_packages enable row level security;
drop policy if exists enterprise_packages_read on public.enterprise_packages;
create policy enterprise_packages_read on public.enterprise_packages for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager','finance']));
drop policy if exists enterprise_packages_write on public.enterprise_packages;
create policy enterprise_packages_write on public.enterprise_packages for all to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager'])) with check (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager']));
revoke all on public.enterprise_packages from anon;
grant select, insert, update, delete on public.enterprise_packages to authenticated;

-- Heading, introduction and "show prices" for the packages page. It shares the link name of the enquiry form.
alter table public.enterprise_inquiry_forms add column if not exists packages_page jsonb not null default '{}'::jsonb check (jsonb_typeof(packages_page) = 'object' and pg_column_size(packages_page) < 4000);
alter table public.enterprise_leads add column if not exists package_id uuid references public.enterprise_packages(id) on delete set null;
create index if not exists enterprise_leads_package_idx on public.enterprise_leads (package_id) where package_id is not null;

-- Managers can also add package photos (files named pk-...). Logos stay with owners and admins.
create or replace function private.enterprise_owns_logo(p_name text) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select case when p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[A-Za-z0-9-]{1,60}\.(png|jpg)$'
    then private.enterprise_has_workspace_role(split_part(p_name, '/', 1)::uuid, case when split_part(p_name, '/', 2) like 'pk-%' then array['owner','admin','manager'] else array['owner','admin'] end) else false end;
$$;
revoke all on function private.enterprise_owns_logo(text) from public, anon;
grant execute on function private.enterprise_owns_logo(text) to authenticated;

-- 3. What the packages link shows. Hidden packages, and prices when they are switched off, never leave the database.
create or replace function public.enterprise_get_packages(p_token text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare f public.enterprise_inquiry_forms; w public.enterprise_workspaces; k text := lower(btrim(coalesce(p_token, ''))); prices boolean;
begin
  if length(k) < 3 then return null; end if;
  select * into f from public.enterprise_inquiry_forms where lower(slug) = k or token = btrim(p_token) limit 1;
  if not found then return null; end if;
  select * into w from public.enterprise_workspaces where id = f.workspace_id;
  prices := coalesce(f.packages_page->>'show_prices', 'true') <> 'false';
  return jsonb_build_object('slug', coalesce(f.slug, f.token), 'enquire', f.is_active, 'title', coalesce(f.packages_page->>'title', ''), 'intro', coalesce(f.packages_page->>'intro', ''), 'show_prices', prices,
    'studio', jsonb_build_object('name', w.name, 'logo', w.logo_url, 'phone', w.phone, 'currency', w.currency, 'instagram', w.instagram, 'style', w.client_style, 'color', w.client_color),
    'packages', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'category', p.category, 'tagline', p.tagline, 'price', case when prices then p.price else 0 end, 'includes', p.includes, 'events', p.events, 'cover_url', p.cover_url, 'popular', p.popular) order by p.sort_order, p.created_at)
                          from (select * from public.enterprise_packages where workspace_id = w.id and visible order by sort_order, created_at limit 60) p), '[]'::jsonb));
end $$;
revoke all on function public.enterprise_get_packages(text) from public;
grant execute on function public.enterprise_get_packages(text) to anon, authenticated;

-- 4. An enquiry remembers the package it came from
create or replace function public.enterprise_submit_inquiry(p_token text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.enterprise_inquiry_forms; v_name text; v_email text; v_phone text; v_msg text; v_type text; v_loc text;
        v_budget numeric; v_date date; v_id uuid; k text := lower(btrim(coalesce(p_token, '')));
        fld jsonb; fid text; ftype text; flabel text; req boolean; val text; arr jsonb; answers jsonb := '{}'::jsonb; hidden text[] := '{}'; pk public.enterprise_packages;
begin
  select * into f from public.enterprise_inquiry_forms where is_active and (token = btrim(coalesce(p_token, '')) or lower(slug) = k) limit 1;
  if not found then raise exception 'This form is not accepting enquiries right now.'; end if;
  if coalesce(p_payload->>'website', '') <> '' then return jsonb_build_object('ok', true, 'message', f.success_message); end if;

  v_name  := left(btrim(coalesce(p_payload->>'name', '')), 120);
  v_email := lower(left(btrim(coalesce(p_payload->>'email', '')), 160));
  v_phone := left(btrim(coalesce(p_payload->>'phone', '')), 30);
  v_msg   := left(btrim(coalesce(p_payload->>'message', '')), 2000);
  v_type  := left(btrim(coalesce(p_payload->>'event_type', '')), 60);
  v_loc   := left(btrim(coalesce(p_payload->>'location', '')), 160);
  -- Not least(): it would turn an empty budget into the limit.
  begin v_budget := nullif(regexp_replace(coalesce(p_payload->>'budget', ''), '[^0-9.]', '', 'g'), '')::numeric; if v_budget > 999999999 then v_budget := 999999999; end if; exception when others then v_budget := null; end;
  begin v_date := nullif(p_payload->>'event_date', '')::date; exception when others then v_date := null; end;

  -- Questions the company switched off are ignored, whatever the browser sent.
  if f.config is not null then
    select coalesce(array_agg(ff->>'id'), '{}') into hidden from jsonb_array_elements(f.config->'steps') s, jsonb_array_elements(s->'fields') ff where coalesce(ff->>'visible', 'true') = 'false';
    if 'phone' = any (hidden) then v_phone := ''; end if;
    if 'email' = any (hidden) then v_email := ''; end if;
    if 'event_type' = any (hidden) then v_type := ''; end if;
    if 'event_date' = any (hidden) then v_date := null; end if;
    if 'location' = any (hidden) then v_loc := ''; end if;
    if 'budget' = any (hidden) then v_budget := null; end if;
    if 'message' = any (hidden) then v_msg := ''; end if;
  end if;

  if v_name = '' then raise exception 'Please enter your name.'; end if;
  if v_email = '' and regexp_replace(v_phone, '[^0-9]', '', 'g') = '' then raise exception 'Please enter a phone number or an email address.'; end if;
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please enter a valid email address.'; end if;

  if f.config is not null then
    for fld in select ff from jsonb_array_elements(f.config->'steps') s, jsonb_array_elements(s->'fields') ff loop
      fid := fld->>'id'; ftype := fld->>'type'; flabel := fld->>'label';
      continue when coalesce(fld->>'visible', 'true') = 'false';
      req := coalesce((fld->>'required')::boolean, false);
      if fid like 'q\_%' then
        if ftype = 'multi' then
          arr := p_payload->'answers'->fid; val := '';
          if coalesce(jsonb_typeof(arr), '') = 'array' and jsonb_array_length(arr) > 0 then
            if exists (select 1 from jsonb_array_elements_text(arr) x where not ((fld->'options') @> to_jsonb(x))) then raise exception 'Please pick from the listed options for: %', flabel; end if;
            select string_agg(x, ', ') into val from jsonb_array_elements_text(arr) x;
          end if;
        else
          val := left(btrim(coalesce(p_payload->'answers'->>fid, '')), case when ftype = 'long' then 2000 else 300 end);
          if val <> '' and ftype in ('chips', 'select') and not ((fld->'options') @> to_jsonb(val)) then raise exception 'Please pick from the listed options for: %', flabel; end if;
          if val <> '' and ftype = 'date' then
            begin perform val::date; exception when others then raise exception 'Please enter a valid date for: %', flabel; end;
          end if;
        end if;
        if val = '' and req then raise exception 'Please answer: %', flabel; end if;
        if val <> '' then answers := answers || jsonb_build_object(case when answers ? flabel then flabel || ' (' || fid || ')' else flabel end, val); end if;
        continue;
      end if;
      -- The budget choice is kept word for word next to the amount.
      val := '';
      if fid = 'budget' then
        val := left(btrim(coalesce(p_payload->>'budget_choice', '')), 60);
        if val <> '' and not (coalesce(fld->'options', '[]'::jsonb) @> to_jsonb(val)) then val := ''; end if;
        if val <> '' then answers := answers || jsonb_build_object(case when answers ? flabel then flabel || ' (budget)' else flabel end, val); end if;
      end if;
      if req then
        if (fid = 'phone' and regexp_replace(v_phone, '[^0-9]', '', 'g') = '') or (fid = 'email' and v_email = '') or (fid = 'event_type' and v_type = '')
           or (fid = 'event_date' and v_date is null) or (fid = 'location' and v_loc = '') or (fid = 'budget' and v_budget is null and val = '') or (fid = 'message' and v_msg = '') then
          raise exception 'Please fill in: %', flabel;
        end if;
      end if;
    end loop;
  end if;

  -- The package they chose on the packages page, if it is still on offer.
  if coalesce(p_payload->>'package_id', '') ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    select * into pk from public.enterprise_packages where id = (p_payload->>'package_id')::uuid and workspace_id = f.workspace_id and visible;
    if pk.id is not null then answers := jsonb_build_object('Package', pk.name) || (answers - 'Package'); end if;
  end if;

  if (select count(*) from public.enterprise_leads where form_id = f.id and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'We are receiving a lot of enquiries right now. Please try again in a few minutes.';
  end if;
  if exists (select 1 from public.enterprise_leads where form_id = f.id and created_at > now() - interval '10 minutes'
             and ((v_email <> '' and contact_email = v_email) or (v_phone <> '' and contact_phone = v_phone))) then
    return jsonb_build_object('ok', true, 'message', f.success_message);
  end if;

  insert into public.enterprise_leads (workspace_id, source, event_type, event_date, location, budget, requirements, status, created_by,
                                       contact_name, contact_email, contact_phone, message, form_id, answers, package_id)
  values (f.workspace_id, 'Enquiry form', nullif(v_type, ''), v_date, nullif(v_loc, ''), coalesce(v_budget, 0), nullif(v_msg, ''), 'new', 'public-form',
          v_name, nullif(v_email, ''), nullif(v_phone, ''), nullif(v_msg, ''), f.id, answers, pk.id)
  returning id into v_id;

  insert into public.enterprise_notifications (workspace_id, kind, title, body, link, entity_type, entity_id)
  values (f.workspace_id, 'lead', 'New enquiry from ' || v_name,
          coalesce(nullif(v_type, ''), 'Enquiry') || coalesce(' · ' || to_char(v_date, 'DD Mon YYYY'), ''), 'leads.html?id=' || v_id, 'lead', v_id);
  return jsonb_build_object('ok', true, 'message', f.success_message);
end $$;

-- 5. Every client page is told the company's look
create or replace function public.enterprise_get_public_form(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.enterprise_inquiry_forms; w public.enterprise_workspaces; k text := lower(btrim(coalesce(p_token, '')));
begin
  select * into f from public.enterprise_inquiry_forms where is_active and (token = btrim(coalesce(p_token, '')) or lower(slug) = k) limit 1;
  if not found then return null; end if;
  select * into w from public.enterprise_workspaces where id = f.workspace_id;
  return jsonb_build_object('studio', w.name, 'phone', w.phone, 'logo', w.logo_url, 'instagram', w.instagram, 'style', w.client_style, 'color', w.client_color, 'slug', f.slug, 'title', f.title, 'intro', f.intro,
    'event_types', to_jsonb(f.event_types), 'ask_date', f.ask_date, 'ask_location', f.ask_location, 'ask_budget', f.ask_budget,
    'success_message', f.success_message, 'config', f.config);
end $$;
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
    'studio', jsonb_build_object('name', w.name, 'logo', w.logo_url, 'phone', w.phone, 'email', w.email, 'address', w.address, 'currency', w.currency, 'instagram', w.instagram, 'style', w.client_style, 'color', w.client_color));
end $$;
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
      'subtotal', i.subtotal, 'discount', i.discount, 'tax_rate', i.tax_rate, 'tax', i.tax, 'total', i.total, 'amount_paid', i.amount_paid, 'terms', i.terms, 'notes', i.notes,
      'events', i.events, 'schedule', i.schedule, 'theme', i.theme),
    'studio', jsonb_build_object('name', w.name, 'phone', w.phone, 'email', w.email, 'address', w.address, 'gstin', w.gstin, 'logo', w.logo_url, 'currency', w.currency, 'bank', w.bank_details, 'instagram', w.instagram, 'style', w.client_style, 'color', w.client_color),
    'client', case when c.id is null then null else jsonb_build_object('name', c.name, 'contact', c.contact_name, 'address', c.address, 'gstin', c.gstin) end,
    'quote_token', (select q.token from public.enterprise_quotes q where q.id = i.quote_id and q.data is not null),
    'quote', (select q.data - 'bank' - 'phone' from public.enterprise_quotes q where q.id = i.quote_id and q.data is not null),
    'track_token', (select p.share_token from public.enterprise_projects p where p.id = i.project_id and p.share_on and p.state = 'open'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('amount', p.amount, 'paid_at', p.paid_at, 'method', p.method) order by p.paid_at)
                          from public.enterprise_invoice_payments p where p.invoice_id = i.id), '[]'::jsonb));
end $$;
create or replace function public.enterprise_get_tracking(p_token text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare p public.enterprise_projects; w public.enterprise_workspaces; cur int;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into p from public.enterprise_projects where share_token = p_token and share_on and state = 'open';
  if not found then return null; end if;
  if p.viewed_at is null or p.viewed_at < now() - interval '5 minutes' then update public.enterprise_projects set viewed_at = now() where id = p.id; end if;
  select * into w from public.enterprise_workspaces where id = p.workspace_id;
  select sort_order into cur from public.enterprise_workflow_stages where id = p.stage_id;
  return jsonb_build_object(
    'title', p.title, 'client', coalesce((select name from public.enterprise_clients where id = p.client_id), (select contact_name from public.enterprise_leads where id = p.lead_id)),
    'note', p.note, 'approved_at', p.approved_at, 'approved_by', p.approved_by,
    'can_approve', p.approved_at is null and exists (select 1 from public.enterprise_invoices i where i.project_id = p.id and i.status in ('issued','part_paid','paid','overdue')),
    'studio', jsonb_build_object('name', w.name, 'logo', w.logo_url, 'phone', w.phone, 'email', w.email, 'instagram', w.instagram, 'style', w.client_style, 'color', w.client_color, 'currency', w.currency),
    'stages', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'key', s.key, 'state', case when s.sort_order < coalesce(cur, 0) or (s.sort_order = cur and s.key = 'done') then 'done' when s.sort_order = cur then 'now' else 'next' end) order by s.sort_order)
                        from public.enterprise_workflow_stages s where s.workspace_id = p.workspace_id and s.client_visible), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('title', coalesce(nullif(e.event_type, ''), e.title), 'date', e.event_date, 'end_date', e.end_date, 'start_time', e.start_time, 'location', e.location, 'status', e.status,
                          'team', case when p.show_team then coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'role', a.assignment_role, 'confirmed', a.status = 'confirmed') order by a.created_at)
                                    from public.enterprise_shoot_assignments a join public.enterprise_crew c on c.id = a.crew_id where a.shoot_id = e.id::text and a.workspace_id = e.workspace_id and a.status <> 'declined'), '[]'::jsonb) end) order by e.event_date, e.start_time)
                        from public.enterprise_events e where e.project_id = p.id and e.workspace_id = p.workspace_id and e.status <> 'cancelled'), '[]'::jsonb),
    'payment', case when p.show_payment then (select jsonb_build_object('total', coalesce(sum(i.total), 0), 'paid', coalesce(sum(i.amount_paid), 0),
                          'invoices', coalesce(jsonb_agg(jsonb_build_object('number', i.invoice_number, 'total', i.total, 'paid', i.amount_paid, 'due_date', i.due_date, 'status', i.status, 'token', i.share_token) order by i.created_at), '[]'::jsonb))
                        from public.enterprise_invoices i where i.project_id = p.id and i.workspace_id = p.workspace_id and i.status in ('issued','part_paid','paid','overdue')) end,
    'deliverables', coalesce((select jsonb_agg(jsonb_build_object('title', t.title, 'status', t.status, 'due_date', t.due_date, 'link', t.delivery_link, 'stage', (select s.name from public.enterprise_pipeline_stages s where s.id = t.stage_id)) order by t.created_at)
                        from public.enterprise_production_tasks t join public.enterprise_events e on e.id::text = t.shoot_id and e.workspace_id = t.workspace_id where e.project_id = p.id and e.status <> 'cancelled'), '[]'::jsonb),
    'links', p.links);
end $$;

notify pgrst, 'reload schema';
