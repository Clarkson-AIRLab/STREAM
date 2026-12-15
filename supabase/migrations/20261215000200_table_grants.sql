-- Table permissions. Newer Supabase projects do not give the API roles access
-- to new tables by default; row-level rules then decide which rows each
-- person sees.
grant select, update (display_name, orcid) on public.profiles to authenticated;

grant select on public.setups, public.library_entries, public.scans, public.inversions to anon, authenticated;
grant insert, update, delete on public.setups, public.library_entries, public.inversions to authenticated;
grant delete on public.scans to authenticated;

grant select, insert, delete on public.setup_members, public.stream_members to authenticated;

-- streams: read access is column by column (no token_hash); owners may rename,
-- change settings or sharing, or delete. New streams come only from create_stream.
grant update (name, settings, visibility) on public.streams to authenticated;
grant delete on public.streams to authenticated;

-- The ingest function and maintenance run as service_role.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function private.can_read_stream(uuid), private.can_read_setup(uuid) to anon, authenticated, service_role;
