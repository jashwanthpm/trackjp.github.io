-- The client-facing quotation page calls this RPC with the anon key.
-- Do not expose the SECURITY DEFINER lookup to signed-in users unnecessarily.
revoke execute on function public.enterprise_get_quote(text) from public, authenticated;
grant execute on function public.enterprise_get_quote(text) to anon;
