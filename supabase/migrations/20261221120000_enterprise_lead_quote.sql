alter table public.enterprise_leads add column if not exists quote jsonb;

-- A client opens their quotation with the unguessable token in the link. Only the quotation and public studio details are returned.
create or replace function public.enterprise_get_quote(p_token text) returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('quote', l.quote, 'studio', jsonb_build_object('name', w.name, 'logo', w.logo_url, 'phone', w.phone, 'email', w.email, 'address', w.address, 'currency', w.currency))
  from public.enterprise_leads l join public.enterprise_workspaces w on w.id = l.workspace_id
  where length(p_token) = 32 and l.quote->>'token' = p_token limit 1
$$;
revoke all on function public.enterprise_get_quote(text) from public;
grant execute on function public.enterprise_get_quote(text) to anon, authenticated;
