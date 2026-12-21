alter table public.enterprise_leads
  add column if not exists quote jsonb;

-- Public quotation links use a 128-bit random token. This function intentionally
-- bypasses lead RLS, but returns only the single quotation matching that token
-- plus the studio's public contact details.
create or replace function public.enterprise_get_quote(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'quote', l.quote,
    'studio', jsonb_build_object(
      'name', w.name,
      'logo', w.logo_url,
      'phone', w.phone,
      'email', w.email,
      'address', w.address,
      'currency', w.currency
    )
  )
  from public.enterprise_leads l
  join public.enterprise_workspaces w on w.id = l.workspace_id
  where p_token ~ '^[0-9a-f]{32}$'
    and l.quote->>'token' = p_token
  limit 1
$$;

revoke all on function public.enterprise_get_quote(text) from public;
grant execute on function public.enterprise_get_quote(text) to anon, authenticated;
