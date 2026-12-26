-- Sakkhi Enterprise: each company writes its own budget choices, the mobile number is required unless the company
-- makes it optional, and the standard heading suits any event. Safe to run more than once.

-- 1. The form layout check also covers the budget choices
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
      if fid = 'budget' and f ? 'options' then
        opts := f->'options';
        if coalesce(jsonb_typeof(opts), '') <> 'array' or jsonb_array_length(opts) > 8 then raise exception 'The budget can have up to 8 choices.'; end if;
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

-- 2. Sending an enquiry also keeps the chosen budget range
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

-- 3. New forms start with short event names
alter table public.enterprise_inquiry_forms alter column event_types set default array['Wedding','Pre-wedding','Engagement','Birthday','Corporate','Product','Other'];

-- 4. Forms made before this change get the new standards once (they are the ones without budget choices)
update public.enterprise_inquiry_forms f set
  title = case when f.title = 'Tell us about your wedding' then 'Tell us about your event' else f.title end,
  config = jsonb_set(f.config, '{steps}', (
    select jsonb_agg(jsonb_set(s, '{fields}', (
      select coalesce(jsonb_agg(case
        when fl->>'id' = 'phone' and coalesce(fl->>'visible', 'true') <> 'false' then fl || jsonb_build_object('required', true, 'label', case when fl->>'label' = 'Phone / WhatsApp' then 'Mobile number' else fl->>'label' end)
        when fl->>'id' = 'budget' then fl || jsonb_build_object('own', true, 'options', jsonb_build_array('Under ₹50,000', '₹50,000 to ₹1 lakh', '₹1 to 2 lakh', 'Above ₹2 lakh'), 'label', case when fl->>'label' = 'Budget (approx.)' then 'Your budget' else fl->>'label' end)
        else fl end order by fn), '[]'::jsonb) from jsonb_array_elements(s->'fields') with ordinality x(fl, fn))) order by sn)
    from jsonb_array_elements(f.config->'steps') with ordinality y(s, sn)))
where f.config is not null
  and exists (select 1 from jsonb_array_elements(f.config->'steps') s, jsonb_array_elements(s->'fields') b where b->>'id' = 'budget' and not (b ? 'options'));
