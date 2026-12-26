-- Data Collection: where each person's photos and videos from a shoot are kept. Only the place is written down; no files are stored.
create table if not exists public.enterprise_data_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.enterprise_workspaces(id) on delete cascade,
  event_id uuid not null references public.enterprise_events(id) on delete cascade,
  assignment_id uuid references public.enterprise_shoot_assignments(id) on delete set null,
  who text not null check (length(btrim(who)) between 1 and 80),                       -- kept even if the shooter is removed later
  kind text check (length(kind) <= 80),
  place text not null check (length(btrim(place)) between 1 and 80),
  folder text check (length(folder) <= 500),
  backup text check (length(backup) <= 80),
  size text check (length(size) <= 40),
  note text check (length(note) <= 500),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists enterprise_data_records_ws_idx on public.enterprise_data_records (workspace_id, created_at desc);
create index if not exists enterprise_data_records_event_idx on public.enterprise_data_records (event_id);
create index if not exists enterprise_data_records_assignment_idx on public.enterprise_data_records (assignment_id);

alter table public.enterprise_data_records enable row level security;
drop policy if exists enterprise_data_records_read on public.enterprise_data_records;
create policy enterprise_data_records_read on public.enterprise_data_records for select to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager','finance']));
drop policy if exists enterprise_data_records_write on public.enterprise_data_records;
create policy enterprise_data_records_write on public.enterprise_data_records for all to authenticated using (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager'])) with check (private.enterprise_has_workspace_role(workspace_id, array['owner','admin','manager']));
revoke all on public.enterprise_data_records from anon;
grant select, insert, update, delete on public.enterprise_data_records to authenticated;

create or replace function private.enterprise_data_record_guard() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare fresh boolean := true;
begin
  if tg_op = 'UPDATE' then fresh := new.workspace_id <> old.workspace_id or new.event_id <> old.event_id; new.updated_at := now(); end if;
  if fresh and not exists (select 1 from public.enterprise_events where id = new.event_id and workspace_id = new.workspace_id) then raise exception 'Shoot not found.'; end if;
  if new.assignment_id is not null and not exists (select 1 from public.enterprise_shoot_assignments where id = new.assignment_id and workspace_id = new.workspace_id and shoot_id = new.event_id::text) then raise exception 'That person is not on this shoot.'; end if;
  return new;
end $$;
drop trigger if exists enterprise_data_record_guard on public.enterprise_data_records;
create trigger enterprise_data_record_guard before insert or update on public.enterprise_data_records for each row execute function private.enterprise_data_record_guard();

-- Writing down the place also means the data came in, which moves the client along the pipeline.
create or replace function private.enterprise_data_record_after() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.assignment_id is not null then update public.enterprise_shoot_assignments set data_received_at = now() where id = new.assignment_id and data_received_at is null; end if;
  return null;
end $$;
drop trigger if exists enterprise_data_record_after on public.enterprise_data_records;
create trigger enterprise_data_record_after after insert or update of assignment_id on public.enterprise_data_records for each row execute function private.enterprise_data_record_after();
revoke all on function private.enterprise_data_record_guard(), private.enterprise_data_record_after() from public, anon, authenticated;
