-- STREAM backend: first schema.
--
-- Decisions this follows (see the backend plan whiteboard):
--   * the lab owns the Supabase project;
--   * everything is private to its owner unless the owner shares it;
--   * stored raw scans are kept for 3 years, then deleted;
--   * instruments send scans through the `ingest` edge function with a
--     per-stream token, never with a user's sign-in.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Profiles: one row per signed-in user, made automatically at sign-up.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  orcid        text,
  created_at   timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name',
                           new.raw_user_meta_data ->> 'user_name',
                           new.email));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Visibility used by setups, library entries and streams.
--   private : the owner only (default)
--   shared  : the owner and the people listed in the matching *_members table
--   public  : anyone, signed in or not, can read
-- ---------------------------------------------------------------------------
create type public.visibility as enum ('private', 'shared', 'public');

-- Saved setups (the diagram plus all settings, as the page stores them today).
create table public.setups (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name        text not null,
  config      jsonb not null,
  visibility  public.visibility not null default 'private',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Library entries: user instrument models, transfer functions, reference data.
create table public.library_entries (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind        text not null,            -- e.g. 'cpc', 'ops', 'aps', 'transfer-function'
  name        text not null,
  body        jsonb not null,
  visibility  public.visibility not null default 'private',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- A stream is one instrument sending scans. The token the bridge uses is
-- shown once when the stream is made; only its SHA-256 is kept.
create table public.streams (
  id            uuid primary key default gen_random_uuid(),
  owner         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name          text not null,
  instrument    text not null,          -- catalog id, e.g. 'tsi-3321'
  settings      jsonb not null default '{}'::jsonb,
  token_hash    text not null unique,
  visibility    public.visibility not null default 'private',
  created_at    timestamptz not null default now(),
  last_scan_at  timestamptz
);

create table public.stream_members (
  stream_id  uuid not null references public.streams (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  primary key (stream_id, user_id)
);

create table public.setup_members (
  setup_id  uuid not null references public.setups (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  primary key (setup_id, user_id)
);

-- Raw scans, as the bridge parsed them from the instrument's export.
create table public.scans (
  id          bigint generated always as identity primary key,
  stream_id   uuid not null references public.streams (id) on delete cascade,
  t_start     timestamptz not null,
  t_end       timestamptz,
  data        jsonb not null,           -- {d_um:[...], y:[...], weight:'dN/dlogDp', ...}
  received_at timestamptz not null default now(),
  unique (stream_id, t_start)           -- re-sent scans are ignored
);
create index scans_stream_time on public.scans (stream_id, t_start desc);

-- Inversion or fit results a user chose to keep for a scan.
create table public.inversions (
  id          bigint generated always as identity primary key,
  scan_id     bigint not null references public.scans (id) on delete cascade,
  owner       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  result      jsonb not null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Who can read what.
-- ---------------------------------------------------------------------------
create function public.can_read_stream(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.streams s
    where s.id = sid
      and (s.visibility = 'public'
           or s.owner = auth.uid()
           or (s.visibility = 'shared' and exists (
                 select 1 from public.stream_members m
                 where m.stream_id = s.id and m.user_id = auth.uid()))))
$$;

create function public.can_read_setup(sid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.setups s
    where s.id = sid
      and (s.visibility = 'public'
           or s.owner = auth.uid()
           or (s.visibility = 'shared' and exists (
                 select 1 from public.setup_members m
                 where m.setup_id = s.id and m.user_id = auth.uid()))))
$$;

alter table public.profiles        enable row level security;
alter table public.setups          enable row level security;
alter table public.setup_members   enable row level security;
alter table public.library_entries enable row level security;
alter table public.streams         enable row level security;
alter table public.stream_members  enable row level security;
alter table public.scans           enable row level security;
alter table public.inversions      enable row level security;

-- Profiles: names are visible to signed-in users (needed to share with someone).
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_own  on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Setups
create policy setups_read on public.setups for select to anon, authenticated
  using (public.can_read_setup(id));
create policy setups_write on public.setups for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
create policy setup_members_read on public.setup_members for select to authenticated
  using (user_id = auth.uid()
         or exists (select 1 from public.setups s where s.id = setup_id and s.owner = auth.uid()));
create policy setup_members_write on public.setup_members for all to authenticated
  using (exists (select 1 from public.setups s where s.id = setup_id and s.owner = auth.uid()))
  with check (exists (select 1 from public.setups s where s.id = setup_id and s.owner = auth.uid()));

-- Library
create policy library_read on public.library_entries for select to anon, authenticated
  using (visibility = 'public' or owner = auth.uid());
create policy library_write on public.library_entries for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

-- Streams (made through create_stream so the token is generated server-side)
create policy streams_read on public.streams for select to anon, authenticated
  using (public.can_read_stream(id));
create policy streams_update on public.streams for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
create policy streams_delete on public.streams for delete to authenticated
  using (owner = auth.uid());
create policy stream_members_read on public.stream_members for select to authenticated
  using (user_id = auth.uid()
         or exists (select 1 from public.streams s where s.id = stream_id and s.owner = auth.uid()));
create policy stream_members_write on public.stream_members for all to authenticated
  using (exists (select 1 from public.streams s where s.id = stream_id and s.owner = auth.uid()))
  with check (exists (select 1 from public.streams s where s.id = stream_id and s.owner = auth.uid()));

-- The token hash never leaves the database: read access is granted column by
-- column, leaving token_hash out (a column revoke alone would not override the
-- table-wide grant Supabase gives these roles).
revoke select on public.streams from anon, authenticated;
grant select (id, owner, name, instrument, settings, visibility, created_at, last_scan_at)
  on public.streams to anon, authenticated;

-- Scans: readable with the stream; written only by the ingest function
-- (service role, which bypasses these policies). Owners may delete.
create policy scans_read on public.scans for select to anon, authenticated
  using (public.can_read_stream(stream_id));
create policy scans_delete on public.scans for delete to authenticated
  using (exists (select 1 from public.streams s where s.id = stream_id and s.owner = auth.uid()));

-- Inversions: anyone who can read the scan sees them; you write your own.
create policy inversions_read on public.inversions for select to anon, authenticated
  using (exists (select 1 from public.scans c where c.id = scan_id
                 and public.can_read_stream(c.stream_id)));
create policy inversions_write on public.inversions for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid()
              and exists (select 1 from public.scans c where c.id = scan_id
                          and public.can_read_stream(c.stream_id)));

-- ---------------------------------------------------------------------------
-- Making a stream and its token. Returns the token once; keep it in the
-- bridge's settings file. Calling rotate_stream_token gives a new one.
-- ---------------------------------------------------------------------------
create function public.create_stream(p_name text, p_instrument text,
                                     p_settings jsonb default '{}'::jsonb)
returns table (stream_id uuid, token text)
language plpgsql security definer set search_path = '' as $$
declare
  t text := encode(extensions.gen_random_bytes(32), 'hex');
  sid uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in first';
  end if;
  insert into public.streams (owner, name, instrument, settings, token_hash)
  values (auth.uid(), p_name, p_instrument, coalesce(p_settings, '{}'::jsonb),
          encode(extensions.digest(t, 'sha256'), 'hex'))
  returning id into sid;
  return query select sid, t;
end $$;

create function public.rotate_stream_token(p_stream uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  update public.streams set token_hash = encode(extensions.digest(t, 'sha256'), 'hex')
  where id = p_stream and owner = auth.uid();
  if not found then
    raise exception 'not your stream';
  end if;
  return t;
end $$;

revoke execute on function public.create_stream(text, text, jsonb) from public, anon;
revoke execute on function public.rotate_stream_token(uuid) from public, anon;
grant  execute on function public.create_stream(text, text, jsonb) to authenticated;
grant  execute on function public.rotate_stream_token(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Live scans go out on the private Realtime topic 'stream:<id>'.
-- Only people who can read the stream may listen.
-- ---------------------------------------------------------------------------
create policy stream_topic_listen on realtime.messages for select to authenticated
  using (case when realtime.topic() ~ '^stream:[0-9a-f-]{36}$'
              then public.can_read_stream(substr(realtime.topic(), 8)::uuid)
              else false end);

-- ---------------------------------------------------------------------------
-- Keep stored raw scans for 3 years. Needs pg_cron (Database > Extensions).
-- ---------------------------------------------------------------------------
create function public.delete_old_scans() returns integer
language sql security definer set search_path = '' as $$
  with d as (delete from public.scans where t_start < now() - interval '3 years' returning 1)
  select count(*)::integer from d
$$;
revoke execute on function public.delete_old_scans() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('stream-scan-retention', '17 3 * * *',
                          'select public.delete_old_scans()');
  else
    raise notice 'pg_cron is not available: schedule public.delete_old_scans() daily by hand';
  end if;
end $$;
