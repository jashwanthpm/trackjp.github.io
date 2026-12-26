-- QR stickers printed before they belong to anything, what is written on them, and what a stranger sees after scanning one.
create table if not exists public.enterprise_stickers (
  code text primary key check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists enterprise_stickers_ws_idx on public.enterprise_stickers (workspace_id, created_at desc);
create table if not exists public.enterprise_sticker_settings (
  workspace_id uuid primary key references public.enterprise_workspaces(id) on delete cascade,
  label text check (length(label) <= 40),                                   -- the name under the number; empty: the company name
  style text not null default 'maroon' check (style in ('maroon','black','plain')),
  contact boolean not null default true                                     -- show phone and Instagram to whoever scans one
);
-- A scan has only the code to go by, so no two companies may share one.
alter table public.enterprise_equipment drop constraint if exists enterprise_equipment_workspace_id_tag_key;
create unique index if not exists enterprise_equipment_tag_idx on public.enterprise_equipment (tag);

alter table public.enterprise_stickers enable row level security;
alter table public.enterprise_sticker_settings enable row level security;
drop policy if exists enterprise_stickers_read on public.enterprise_stickers;
create policy enterprise_stickers_read on public.enterprise_stickers for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager','finance']));
drop policy if exists enterprise_sticker_settings_read on public.enterprise_sticker_settings;
create policy enterprise_sticker_settings_read on public.enterprise_sticker_settings for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager','finance']));
drop policy if exists enterprise_sticker_settings_write on public.enterprise_sticker_settings;
create policy enterprise_sticker_settings_write on public.enterprise_sticker_settings for all to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager'])) with check (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager']));
revoke all on public.enterprise_stickers, public.enterprise_sticker_settings from anon, authenticated;
grant select on public.enterprise_stickers to authenticated;                -- made only by enterprise_make_stickers
grant select, insert, update on public.enterprise_sticker_settings to authenticated;

create or replace function private.enterprise_sticker_code() returns text
language plpgsql volatile security definer set search_path = pg_catalog, public as $$
declare letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text;  -- no 0/O/1/I, easy to read off a small sticker
begin
  loop
    select string_agg(substr(letters, 1 + floor(random() * 32)::int, 1), '') into c from generate_series(1, 6);
    exit when not exists (select 1 from public.enterprise_equipment where tag = c) and not exists (select 1 from public.enterprise_stickers where code = c);
  end loop;
  return c;
end $$;

create or replace function public.enterprise_make_stickers(p_workspace uuid, p_count int) returns text[]
language plpgsql security definer set search_path = pg_catalog, public as $$
declare unused int; made text[] := '{}'; c text;
begin
  if not private.enterprise_has_workspace_role(p_workspace, array['owner','admin','manager']) then raise exception 'You cannot make stickers for this company.'; end if;
  if p_count is null or p_count < 1 or p_count > 200 then raise exception 'You can make 1 to 200 stickers at a time.'; end if;
  perform pg_advisory_xact_lock(hashtext('stickers' || p_workspace));
  select count(*) into unused from public.enterprise_stickers s where s.workspace_id = p_workspace and not exists (select 1 from public.enterprise_equipment e where e.tag = s.code);
  if unused + p_count > 500 then raise exception 'You already have % unused stickers. Print those again or put them on your equipment first.', unused; end if;
  for i in 1..p_count loop c := private.enterprise_sticker_code(); insert into public.enterprise_stickers (code, workspace_id, created_by) values (c, p_workspace, auth.uid()::text); made := made || c; end loop;
  return made;
end $$;

create or replace function private.enterprise_equipment_guard() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  new.name := btrim(new.name); new.holder := nullif(btrim(new.holder), ''); new.place := nullif(btrim(new.place), '');
  new.tag := upper(regexp_replace(coalesce(new.tag, ''), '[^A-Za-z0-9]', '', 'g'));
  if new.holder is null then new.due_back := null; end if;
  if tg_op = 'UPDATE' then
    if new.workspace_id <> old.workspace_id then raise exception 'Equipment cannot be moved to another company.'; end if;
    if new.tag = '' then new.tag := old.tag; end if; new.updated_at := now();
    new.held_since := case when new.holder is null then null when new.holder is distinct from old.holder then now() else old.held_since end;
  else
    new.held_since := case when new.holder is null then null else now() end;
  end if;
  -- An item takes a printed sticker of this company, or gets a code of its own.
  if new.tag = '' then new.tag := private.enterprise_sticker_code();
  elsif tg_op = 'INSERT' or new.tag <> old.tag then
    if not exists (select 1 from public.enterprise_stickers where code = new.tag and workspace_id = new.workspace_id) then raise exception 'The code % is not one of your printed stickers.', new.tag; end if;
    if exists (select 1 from public.enterprise_equipment where tag = new.tag and id <> new.id) then raise exception 'The sticker % is already on other equipment.', new.tag; end if;
  end if;
  return new;
end $$;

-- What anyone sees after scanning: whose it is and, if the company allows it, how to reach them. Never who has it or where it is kept.
create or replace function public.enterprise_equipment_public(p_code text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); e public.enterprise_equipment; w public.enterprise_workspaces; ws uuid; show boolean;
begin
  if length(c) <> 6 then return null; end if;
  select * into e from public.enterprise_equipment where tag = c;
  ws := e.workspace_id; if ws is null then select workspace_id into ws from public.enterprise_stickers where code = c; end if;
  if ws is null then return null; end if;
  select * into w from public.enterprise_workspaces where id = ws;
  show := coalesce((select contact from public.enterprise_sticker_settings where workspace_id = ws), true);
  return jsonb_build_object('code', c, 'item', case when e.id is null then null else jsonb_build_object('name', e.name, 'kind', e.kind, 'lost', e.status = 'lost') end,
    'studio', jsonb_build_object('name', w.name, 'logo', w.logo_url, 'phone', case when show then w.phone end, 'instagram', case when show then w.instagram end, 'style', w.client_style, 'color', w.client_color));
end $$;
revoke all on function private.enterprise_sticker_code(), private.enterprise_equipment_guard() from public, anon, authenticated;
revoke all on function public.enterprise_make_stickers(uuid, int), public.enterprise_equipment_public(text) from public, anon, authenticated;
grant execute on function public.enterprise_make_stickers(uuid, int) to authenticated;
grant execute on function public.enterprise_equipment_public(text) to anon, authenticated;
notify pgrst, 'reload schema';
