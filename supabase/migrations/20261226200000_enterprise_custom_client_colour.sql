-- Sakkhi Enterprise: a company can use any colour of its own (saved as #rrggbb) for everything clients open.
-- Safe to run more than once.
alter table public.enterprise_workspaces drop constraint if exists enterprise_workspaces_client_color_check;
alter table public.enterprise_workspaces add constraint enterprise_workspaces_client_color_check
  check (client_color in ('gold', 'rose', 'emerald', 'sky', 'violet') or client_color ~ '^#[0-9a-f]{6}$');
