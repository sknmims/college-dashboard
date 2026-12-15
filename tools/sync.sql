-- Phone and PC sync, for a free Supabase project. Run once, then add a row for each person (README, "Phone and PC sync").
-- The app locks everything on the device first, so this only ever holds unreadable text under a long random name.
create schema if not exists private;
create table private.sync (id text primary key check (id ~ '^[0-9a-f]{64}$'), v bigint not null default 0, data text not null default '', at timestamptz not null default now());
alter table private.sync enable row level security; -- no policies: the two functions below are the only way in
create function public.sync_get(i text, seen bigint) returns table (v bigint, data text) language sql stable security definer set search_path = ''
  as $$ select s.v, s.data from private.sync s where s.id = i and s.v > seen $$;
-- Saves only if nobody else saved since "was". Otherwise it returns nothing, and the app combines both and tries again.
create function public.sync_put(i text, was bigint, d text) returns bigint language sql volatile security definer set search_path = ''
  as $$ update private.sync s set v = s.v + 1, data = d, at = now() where s.id = i and s.v = was and length(d) between 1 and 2000000 returning s.v $$;
revoke execute on function public.sync_get(text, bigint), public.sync_put(text, bigint, text) from public, authenticated;
grant execute on function public.sync_get(text, bigint), public.sync_put(text, bigint, text) to anon;
