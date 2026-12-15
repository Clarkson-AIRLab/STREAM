-- Helper functions used inside access rules live in a schema the API does not
-- expose, so they cannot be called as /rest/v1/rpc/... endpoints.
create schema if not exists private;
grant usage on schema private to anon, authenticated, service_role;
alter function public.can_read_stream(uuid) set schema private;
alter function public.can_read_setup(uuid) set schema private;
alter function public.handle_new_user() set schema private;
revoke execute on function private.handle_new_user() from public, anon, authenticated;
