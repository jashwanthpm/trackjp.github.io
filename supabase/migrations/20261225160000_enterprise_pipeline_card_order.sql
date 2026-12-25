-- Cards on the Production Pipeline keep the order they were dragged into. Empty means: newest first.
alter table public.enterprise_projects add column if not exists position double precision;
