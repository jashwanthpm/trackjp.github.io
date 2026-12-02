-- Sakkhi Enterprise: Form Studio. Each company gets its own link name (/enquiry/your-company) and an editable,
-- step-by-step enquiry form. Safe to run more than once. Needs foundation v2.

do $$ begin
  if to_regclass('public.enterprise_inquiry_forms') is null then
    raise exception 'Apply the Enterprise foundation v2 migration first.';
  end if;
end $$;

alter table public.enterprise_inquiry_forms add column if not exists slug text;
alter table public.enterprise_inquiry_forms add column if not exists config jsonb;
alter table public.enterprise_leads add column if not exists answers jsonb not null default '{}'::jsonb;

-- 1. Link names ---------------------------------------------------------------------------------
create or replace function private.enterprise_slugify(p text) returns text language sql immutable as $$
  select trim(both '-' from regexp_replace(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '-', 'g'), '-+', '-', 'g'))
$$;

-- Returns null when the link name is fine, otherwise the reason: 'format' or 'reserved'.
create or replace function private.enterprise_slug_problem(p_slug text) returns text language plpgsql immutable as $$
begin
  if p_slug is null or p_slug !~ '^[a-z0-9](?:[a-z0-9]|-(?!-)){1,38}[a-z0-9]$' then return 'format'; end if;
  if p_slug ~ '^[a-f0-9]{18}$' then return 'reserved'; end if;      -- looks like an old-style code link
  if p_slug = any (array['admin','api','app','enterprise','booking','ledger','invoice','invoices','enquiry','enquiries','login','logout','signup','sakkhi',
                         'support','help','www','static','assets','settings','dashboard','shooters','solo','mcp','connect','docs','meeting','quotation',
                         'notifications','privacy','terms','about','contact','pricing','blog','test','demo','null','undefined']) then return 'reserved'; end if;
  return null;
end $$;

-- 2. The form layout is checked here, so nothing odd can ever be saved or shown to a client ------
create or replace function private.enterprise_form_config_check(cfg jsonb) returns void language plpgsql immutable as $$
declare s jsonb; f jsonb; o jsonb; total int := 0; ids text[] := '{}'; fid text; ftype text; has_name boolean := false; opts jsonb;
        std jsonb := '{"name":"text","phone":"phone","email":"email","event_type":"chips","event_date":"date","location":"text","budget":"budget","message":"long"}';
begin
  if cfg is null then return; end if;
  if coalesce(jsonb_typeof(cfg), '') <> 'object' or coalesce(jsonb_typeof(cfg->'steps'), '') <> 'array' then raise exception 'The form layout is not valid.'; end if;
  if jsonb_array_length(cfg->'steps') < 1 or jsonb_array_length(cfg->'steps') > 6 then raise exception 'A form can have 1 to 6 steps.'; end if;
  if cfg ? 'accent' and (cfg->>'accent') not in ('gold', 'rose', 'emerald', 'sky', 'violet') then raise exception 'Unknown colour.'; end if;
  for s in select * from jsonb_array_elements(cfg->'steps') loop
    if coalesce(jsonb_typeof(s), '') <> 'object' or coalesce(jsonb_typeof(s->'fields'), '') <> 'array' then raise exception 'The form layout is not valid.'; end if;
    if length(coalesce(s->>'title', '')) > 60 or length(coalesce(s->>'subtitle', '')) > 120 then raise exception 'A step title or subtitle is too long.'; end if;
    for f in select * from jsonb_array_elements(s->'fields') loop
      total := total + 1;
      if total > 25 then raise exception 'A form can have at most 25 questions.'; end if;
      if coalesce(jsonb_typeof(f), '') <> 'object' then raise exception 'The form layout is not valid.'; end if;
      fid := f->>'id'; ftype := f->>'type';
      if fid is null or fid !~ '^(name|phone|email|event_type|event_date|location|budget|message|q_[a-z0-9]{1,20})$' then raise exception 'A question has an invalid id.'; end if;
      if fid = any (ids) then raise exception 'A question appears twice.'; end if;
      ids := ids || fid;
      if ftype is null or ftype not in ('text', 'long', 'phone', 'email', 'date', 'budget', 'chips', 'multi', 'select') then raise exception 'A question has an unknown type.'; end if;
      if std ? fid and not (ftype = std->>fid or (fid = 'event_type' and ftype in ('chips', 'select'))) then raise exception 'A built-in question has the wrong type.'; end if;
      if length(coalesce(f->>'label', '')) < 1 or length(f->>'label') > 120 then raise exception 'Every question needs a label of up to 120 characters.'; end if;
      if ftype in ('chips', 'multi', 'select') then
        opts := f->'options';
        if coalesce(jsonb_typeof(opts), '') <> 'array' or jsonb_array_length(opts) < 1 or jsonb_array_length(opts) > 12 then raise exception 'Choice questions need 1 to 12 options.'; end if;
        for o in select * from jsonb_array_elements(opts) loop
          if coalesce(jsonb_typeof(o), '') <> 'string' or length(o #>> '{}') < 1 or length(o #>> '{}') > 60 then raise exception 'Each option must be 1 to 60 characters.'; end if;
        end loop;
      end if;
      if fid = 'name' then
        has_name := true;
        if (f->>'visible') = 'false' or (f->>'required') = 'false' then raise exception 'The name question is always shown and required.'; end if;
      end if;
    end loop;
  end loop;
  if not has_name then raise exception 'The form must ask for a name.'; end if;
  if not exists (select 1 from jsonb_array_elements(cfg->'steps') s2, jsonb_array_elements(s2->'fields') f2
                 where f2->>'id' in ('phone', 'email') and coalesce(f2->>'visible', 'true') <> 'false') then
    raise exception 'Ask for a phone number or an email so you can reply.';
  end if;
end $$;

-- 3. Before every save: check the layout, tidy the link name, or make one from the company name -----
create or replace function private.enterprise_form_before_write() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare base text; cand text; n int := 1; wname text; why text;
begin
  perform private.enterprise_form_config_check(new.config);
  new.slug := nullif(lower(btrim(coalesce(new.slug, ''))), '');
  if new.slug is null then
    select name into wname from public.enterprise_workspaces where id = new.workspace_id;
    base := trim(both '-' from left(private.enterprise_slugify(wname), 40));
    if private.enterprise_slug_problem(base) is not null then base := 'studio'; end if;
    cand := base;
    while exists (select 1 from public.enterprise_inquiry_forms f where lower(f.slug) = cand and f.id <> new.id) or private.enterprise_slug_problem(cand) is not null loop
      n := n + 1; cand := left(base, 39 - length(n::text)) || '-' || n;
    end loop;
    new.slug := cand;
  else
    why := private.enterprise_slug_problem(new.slug);
    if why = 'reserved' then raise exception 'That link name is reserved. Please choose another.'; end if;
    if why is not null then raise exception 'Use 3 to 40 letters, numbers or single hyphens for the link.'; end if;
  end if;
  return new;
end $$;

drop trigger if exists enterprise_form_before_write on public.enterprise_inquiry_forms;
create trigger enterprise_form_before_write before insert or update on public.enterprise_inquiry_forms
  for each row execute function private.enterprise_form_before_write();

update public.enterprise_inquiry_forms set name = name where slug is null;       -- gives every existing form its link name
create unique index if not exists enterprise_inquiry_forms_slug_key on public.enterprise_inquiry_forms (lower(slug)) where slug is not null;

-- 4. "Is this link name free?" for the editor. Link names are public anyway, so this reveals nothing private.
create or replace function public.enterprise_slug_available(p_slug text, p_form_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s text := lower(btrim(coalesce(p_slug, ''))); why text;
begin
  if auth.uid() is null or not exists (select 1 from public.enterprise_workspace_members m
       where m.user_id = auth.uid()::text and m.status = 'active' and m.role in ('owner', 'admin', 'manager')) then raise exception 'not allowed'; end if;
  why := private.enterprise_slug_problem(s);
  if why is not null then return jsonb_build_object('ok', false, 'reason', why); end if;
  if exists (select 1 from public.enterprise_inquiry_forms f where lower(f.slug) = s and (p_form_id is null or f.id <> p_form_id)) then
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end if;
  return jsonb_build_object('ok', true, 'slug', s);
end $$;
revoke all on function public.enterprise_slug_available(text, uuid) from public, anon;
grant execute on function public.enterprise_slug_available(text, uuid) to authenticated;

-- 5. The public form: found by link name (or the older code link), returns the layout -------------
create or replace function public.enterprise_get_public_form(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.enterprise_inquiry_forms; w public.enterprise_workspaces; k text := lower(btrim(coalesce(p_token, '')));
begin
  select * into f from public.enterprise_inquiry_forms where is_active and (token = btrim(coalesce(p_token, '')) or lower(slug) = k) limit 1;
  if not found then return null; end if;
  select * into w from public.enterprise_workspaces where id = f.workspace_id;
  return jsonb_build_object('studio', w.name, 'phone', w.phone, 'logo', w.logo_url, 'slug', f.slug, 'title', f.title, 'intro', f.intro,
    'event_types', to_jsonb(f.event_types), 'ask_date', f.ask_date, 'ask_location', f.ask_location, 'ask_budget', f.ask_budget,
    'success_message', f.success_message, 'config', f.config);
end $$;

-- 6. Sending an enquiry: same protections as before, plus the layout's own rules and custom answers -
create or replace function public.enterprise_submit_inquiry(p_token text, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f public.enterprise_inquiry_forms; v_name text; v_email text; v_phone text; v_msg text; v_type text; v_loc text;
        v_budget numeric; v_date date; v_id uuid; k text := lower(btrim(coalesce(p_token, '')));
        fld jsonb; fid text; ftype text; flabel text; req boolean; val text; arr jsonb; answers jsonb := '{}'::jsonb; hidden text[] := '{}';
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
  begin v_budget := least(nullif(regexp_replace(coalesce(p_payload->>'budget', ''), '[^0-9.]', '', 'g'), '')::numeric, 999999999); exception when others then v_budget := null; end;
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
      elsif req then
        if (fid = 'phone' and regexp_replace(v_phone, '[^0-9]', '', 'g') = '') or (fid = 'email' and v_email = '') or (fid = 'event_type' and v_type = '')
           or (fid = 'event_date' and v_date is null) or (fid = 'location' and v_loc = '') or (fid = 'budget' and v_budget is null) or (fid = 'message' and v_msg = '') then
          raise exception 'Please fill in: %', flabel;
        end if;
      end if;
    end loop;
  end if;

  if (select count(*) from public.enterprise_leads where form_id = f.id and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'We are receiving a lot of enquiries right now. Please try again in a few minutes.';
  end if;
  if exists (select 1 from public.enterprise_leads where form_id = f.id and created_at > now() - interval '10 minutes'
             and ((v_email <> '' and contact_email = v_email) or (v_phone <> '' and contact_phone = v_phone))) then
    return jsonb_build_object('ok', true, 'message', f.success_message);
  end if;

  insert into public.enterprise_leads (workspace_id, source, event_type, event_date, location, budget, requirements, status, created_by,
                                       contact_name, contact_email, contact_phone, message, form_id, answers)
  values (f.workspace_id, 'Enquiry form', nullif(v_type, ''), v_date, nullif(v_loc, ''), coalesce(v_budget, 0), nullif(v_msg, ''), 'new', 'public-form',
          v_name, nullif(v_email, ''), nullif(v_phone, ''), nullif(v_msg, ''), f.id, answers)
  returning id into v_id;

  insert into public.enterprise_notifications (workspace_id, kind, title, body, link, entity_type, entity_id)
  values (f.workspace_id, 'lead', 'New enquiry from ' || v_name,
          coalesce(nullif(v_type, ''), 'Enquiry') || coalesce(' · ' || to_char(v_date, 'DD Mon YYYY'), ''), 'leads.html?id=' || v_id, 'lead', v_id);
  return jsonb_build_object('ok', true, 'message', f.success_message);
end $$;

revoke all on function public.enterprise_get_public_form(text) from public;
revoke all on function public.enterprise_submit_inquiry(text, jsonb) from public;
grant execute on function public.enterprise_get_public_form(text) to anon, authenticated;
grant execute on function public.enterprise_submit_inquiry(text, jsonb) to anon, authenticated;
