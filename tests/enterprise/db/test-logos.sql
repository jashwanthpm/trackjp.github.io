-- Company logos: who may add and remove files. Run after every Enterprise migration.
\set ON_ERROR_STOP on
truncate enterprise_workspaces cascade; truncate auth.users; truncate storage.objects;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('11111111-1111-1111-1111-111111111111', 'o@t.com', now(), '{}'), ('33333333-3333-3333-3333-333333333333', 'm@t.com', now(), '{}'), ('44444444-4444-4444-4444-444444444444', 'x@t.com', now(), '{}');
create temp table k(id uuid); grant all on k to authenticated;
set role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false); insert into k select enterprise_create_workspace('Acme');
do $$ declare ws text := (select id from k); bad text; begin
  insert into enterprise_workspace_members (workspace_id, email, role) values (ws::uuid, 'm@t.com', 'manager');
  insert into storage.objects (bucket_id, name) values ('company-logos', ws || '/a1.png');
  foreach bad in array array['a1.png', ws || '/x/a.png', ws || '/a.svg', '../' || ws || '/a.png'] loop
    begin insert into storage.objects (bucket_id, name) values ('company-logos', bad); raise exception 'accepted %', bad; exception when insufficient_privilege then null; end; end loop;
  begin insert into storage.objects (bucket_id, name) values ('other', ws || '/a1.png'); raise exception 'accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);
do $$ begin begin insert into storage.objects (bucket_id, name) values ('company-logos', (select id from k) || '/b.png'); raise exception 'accepted'; exception when insufficient_privilege then null; end; end $$;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
do $$ declare n int; begin
  begin insert into storage.objects (bucket_id, name) values ('company-logos', (select id from k) || '/c.png'); raise exception 'accepted'; exception when insufficient_privilege then null; end;
  delete from storage.objects; get diagnostics n = row_count; assert n = 0, 'another company cannot remove it';
end $$;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$ declare n int; begin delete from storage.objects; get diagnostics n = row_count; assert n = 1; end $$;
reset role; delete from enterprise_workspaces;
\echo 'logos: all checks passed'
