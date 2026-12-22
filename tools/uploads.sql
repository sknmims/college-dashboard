-- Files on their way to OneDrive, for the same Supabase project as tools/sync.sql. Run after it, then deploy tools/uploads.ts as a function called "up" with JWT checking off.
-- A file waits in the "inbox" bucket until the Power Automate flow has saved it, and is then deleted.
alter table private.sync add column flow text unique check (flow ~ '^[0-9a-f]{64}$'); -- what the flow uses to read the list, set from nameOf(secret, "flow")
create table public.uploads (id uuid primary key default gen_random_uuid(), owner text not null references private.sync(id) on delete cascade, path text not null, size bigint not null, st text not null default 'new' check (st in ('new', 'sent', 'done', 'failed')), tries int not null default 0, why text, rep boolean not null default false, at timestamptz not null default now());
alter table public.uploads enable row level security; revoke all on public.uploads from anon, authenticated; -- no policies: only the function gets in
create function public.up_owner(i text, f text) returns text language sql stable security definer set search_path = ''
  as $$ select s.id from private.sync s where s.id = i or s.flow = f limit 1 $$;
revoke execute on function public.up_owner(text, text) from public, anon, authenticated; grant execute on function public.up_owner(text, text) to service_role;
insert into storage.buckets (id, name, public, file_size_limit) values ('inbox', 'inbox', false, 52428800);
-- The names of the files in the OneDrive folder, kept up to date by the flow, so College can list them with the PC off. Names and sizes only.
create table public.files (owner text not null references private.sync(id) on delete cascade, path text not null, key text not null, size bigint not null, at timestamptz not null default now(), primary key (owner, path));
alter table public.files enable row level security; revoke all on public.files from anon, authenticated; -- no policies: only the function gets in
-- Links in mail that the link flow can't save (Harvard, Google, Dropbox, folders), so College lists them under their course with the PC off. Address, shown name, course, the mail's subject and date.
create table public.links (owner text not null references private.sync(id) on delete cascade, url text not null, name text not null, course text not null default '', mail text not null default '', at timestamptz not null, seen timestamptz not null default now(), primary key (owner, url));
alter table public.links enable row level security; revoke all on public.links from anon, authenticated; -- no policies: only the function gets in
alter table public.uploads add column del boolean not null default false; -- a delete request from College: the flow deletes the OneDrive file instead of saving one

alter table public.uploads add column mv text;
