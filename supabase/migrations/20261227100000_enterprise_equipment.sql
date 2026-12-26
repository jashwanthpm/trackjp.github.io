-- Equipment and hard drives a company owns, where each one is now, and who had it before.
-- Hard drives are equipment too (kind 'drive'): Data Collection shows them with the shoots saved on each.
create table if not exists public.enterprise_equipment (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  kind text not null default 'other' check (kind in ('camera','lens','video','light','mic','headphones','drone','support','battery','cable','drive','card','reader','laptop','monitor','phone','bag','other')),
  name text not null check (length(btrim(name)) between 1 and 80),
  serial text check (length(serial) <= 80),
  tag text not null default '',                                             -- the short code printed on its sticker; set by the database
  place text check (length(place) <= 80),                                   -- where it is kept when nobody has it
  holder text check (length(holder) <= 80),                                 -- who has it now; empty when it is in its place
  due_back date,
  held_since timestamptz,
  status text not null default 'ok' check (status in ('ok','repair','lost','retired')),
  capacity_gb numeric(12,1) check (capacity_gb > 0),
  used_gb numeric(12,1) check (used_gb >= 0),                               -- empty: counted from the shoots saved on it
  note text check (length(note) <= 500),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, tag)
);
create index if not exists enterprise_equipment_ws_idx on public.enterprise_equipment (workspace_id, created_at desc);
-- Shoots point to a drive by its name, so two drives cannot share one.
create unique index if not exists enterprise_equipment_drive_name_idx on public.enterprise_equipment (workspace_id, lower(btrim(name))) where kind = 'drive';

create table if not exists public.enterprise_equipment_moves (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  equipment_id uuid not null references public.enterprise_equipment(id) on delete cascade,
  holder text,                                                              -- empty: it came back
  due_back date,
  moved_by text,
  moved_at timestamptz not null default now()
);
create index if not exists enterprise_equipment_moves_item_idx on public.enterprise_equipment_moves (equipment_id, moved_at desc);
create index if not exists enterprise_equipment_moves_ws_idx on public.enterprise_equipment_moves (workspace_id);

alter table public.enterprise_equipment enable row level security;
alter table public.enterprise_equipment_moves enable row level security;
drop policy if exists enterprise_equipment_read on public.enterprise_equipment;
create policy enterprise_equipment_read on public.enterprise_equipment for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager','finance']));
drop policy if exists enterprise_equipment_write on public.enterprise_equipment;
create policy enterprise_equipment_write on public.enterprise_equipment for all to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager'])) with check (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager']));
drop policy if exists enterprise_equipment_moves_read on public.enterprise_equipment_moves;
create policy enterprise_equipment_moves_read on public.enterprise_equipment_moves for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager','finance']));
revoke all on public.enterprise_equipment, public.enterprise_equipment_moves from anon, authenticated;
grant select, insert, update, delete on public.enterprise_equipment to authenticated;
grant select on public.enterprise_equipment_moves to authenticated;         -- written only by the trigger below

create or replace function private.enterprise_equipment_guard() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';          -- no 0/O/1/I, easy to read off a small sticker
begin
  new.name := btrim(new.name); new.holder := nullif(btrim(new.holder), ''); new.place := nullif(btrim(new.place), '');
  if new.holder is null then new.due_back := null; end if;
  if tg_op = 'INSERT' then
    loop
      select string_agg(substr(letters, 1 + floor(random() * 32)::int, 1), '') into new.tag from generate_series(1, 6);
      exit when not exists (select 1 from public.enterprise_equipment where workspace_id = new.workspace_id and tag = new.tag);
    end loop;
    new.held_since := case when new.holder is null then null else now() end;
  else
    if new.workspace_id <> old.workspace_id then raise exception 'Equipment cannot be moved to another company.'; end if;
    new.tag := old.tag; new.updated_at := now();
    new.held_since := case when new.holder is null then null when new.holder is distinct from old.holder then now() else old.held_since end;
  end if;
  return new;
end $$;
drop trigger if exists enterprise_equipment_guard on public.enterprise_equipment;
create trigger enterprise_equipment_guard before insert or update on public.enterprise_equipment for each row execute function private.enterprise_equipment_guard();

create or replace function private.enterprise_equipment_after() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if (tg_op = 'INSERT' and new.holder is not null) or (tg_op = 'UPDATE' and new.holder is distinct from old.holder) then
    insert into public.enterprise_equipment_moves (workspace_id, equipment_id, holder, due_back, moved_by) values (new.workspace_id, new.id, new.holder, new.due_back, auth.uid()::text);
  end if;
  -- A renamed drive keeps its shoots.
  if tg_op = 'UPDATE' and old.kind = 'drive' and new.name <> old.name then
    update public.enterprise_data_records set place = new.name where workspace_id = new.workspace_id and lower(btrim(place)) = lower(btrim(old.name));
    update public.enterprise_data_records set backup = new.name where workspace_id = new.workspace_id and lower(btrim(backup)) = lower(btrim(old.name));
  end if;
  return null;
end $$;
drop trigger if exists enterprise_equipment_after on public.enterprise_equipment;
create trigger enterprise_equipment_after after insert or update on public.enterprise_equipment for each row execute function private.enterprise_equipment_after();
revoke all on function private.enterprise_equipment_guard(), private.enterprise_equipment_after() from public, anon, authenticated;
notify pgrst, 'reload schema';
