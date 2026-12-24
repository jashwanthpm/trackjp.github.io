-- How many people a shoot needs. Already applied to the live project; kept here so the migration history is complete.
alter table public.enterprise_events
  add column if not exists crew_needed int not null default 2 check (crew_needed between 0 and 50);
