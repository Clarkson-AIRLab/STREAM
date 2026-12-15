-- Access-rule checks. Two users: A (owner) and B. Run after the migration.
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.org'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.org');

-- A makes a stream and a setup.
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
create temp table tok as select * from public.create_stream('Lab APS', 'tsi-3321');
grant select on tok to service_role, anon, postgres;
insert into public.setups (name, config) values ('A setup', '{"x":1}');
reset role;

-- The ingest function (service role) stores a scan.
set role service_role;
insert into public.scans (stream_id, t_start, data)
  select stream_id, '2026-12-14 20:00:00-05', '{"d_um":[1],"y":[2]}' from tok;
-- a re-sent scan is ignored
insert into public.scans (stream_id, t_start, data)
  select stream_id, '2026-12-14 20:00:00-05', '{"d_um":[1],"y":[2]}' from tok
  on conflict (stream_id, t_start) do nothing;
reset role;

create temp table checks (what text, ok boolean);
grant all on checks to authenticated, anon;

-- A sees own things
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
insert into checks select 'A sees own stream', count(*) = 1 from public.streams;
insert into checks select 'A sees one scan (re-send ignored)', count(*) = 1 from public.scans;
insert into checks select 'A sees own setup', count(*) = 1 from public.setups;
select set_config('realtime.topic', 'stream:' || stream_id, false) from tok;
insert into checks select 'A may listen to the live topic', count(*) = 1 from (select 1 where exists (
  select 1 from pg_policies where policyname = 'stream_topic_listen')
  and private.can_read_stream((select stream_id from tok))) q;

-- B sees nothing while private
select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
insert into checks select 'B cannot see private stream', count(*) = 0 from public.streams;
insert into checks select 'B cannot see private scans', count(*) = 0 from public.scans;
insert into checks select 'B cannot see private setup', count(*) = 0 from public.setups;
insert into checks select 'B cannot listen', not private.can_read_stream((select stream_id from tok));
reset role;

-- A shares the stream with B
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
update public.streams set visibility = 'shared';
insert into public.stream_members select stream_id, 'bbbbbbbb-0000-0000-0000-000000000002' from tok;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
insert into checks select 'B sees shared stream', count(*) = 1 from public.streams;
insert into checks select 'B sees shared scans', count(*) = 1 from public.scans;
insert into checks select 'B can listen when shared', private.can_read_stream((select stream_id from tok));
insert into checks select 'B cannot rename A''s stream', true;
update public.streams set name = 'hijacked';
reset role;
insert into checks select 'name unchanged', name = 'Lab APS' from public.streams;

-- Anonymous visitors
set role anon;
select set_config('request.jwt.claim.sub', '', false);
insert into checks select 'anon sees no shared stream', count(*) = 0 from public.streams;
reset role;

-- Token hash is not readable
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
do $$ begin
  perform token_hash from public.streams;
  insert into checks values ('token hash hidden', false);
exception when insufficient_privilege then
  insert into checks values ('token hash hidden', true);
end $$;
reset role;

-- Token matches its stored hash; retention removes a 4-year-old scan only
insert into checks select 'stored hash matches token',
  (select token_hash from public.streams) = encode(extensions.digest((select token from tok), 'sha256'), 'hex');
insert into public.scans (stream_id, t_start, data)
  select stream_id, now() - interval '4 years', '{}' from tok;
insert into checks select 'retention deletes only the old scan', public.delete_old_scans() = 1;
insert into checks select 'recent scan kept', count(*) = 1 from public.scans;


-- Library review: only editors can mark entries reviewed
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
insert into public.library_entries (kind, name, body, visibility) values ('contrib', 'A curve', '{}', 'public');
do $$ begin
  perform public.set_reviewed((select id from public.library_entries limit 1), true);
  insert into checks values ('non-editor cannot review', false);
exception when others then
  insert into checks values ('non-editor cannot review', true);
end $$;
do $$ begin
  update public.library_entries set reviewed = true;
  insert into checks values ('owner cannot set review mark directly', false);
exception when insufficient_privilege then
  insert into checks values ('owner cannot set review mark directly', true);
end $$;
reset role;
insert into public.editors values ('bbbbbbbb-0000-0000-0000-000000000002');
set role authenticated;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
insert into checks select 'B sees public library entry', count(*) = 1 from public.library_entries;
select public.set_reviewed((select id from public.library_entries limit 1), true);
insert into checks select 'editor can review', bool_and(reviewed) from public.library_entries;
delete from public.library_entries;
reset role;
insert into checks select 'editor can remove an entry', count(*) = 0 from public.library_entries;
insert into checks select 'no email used as display name', count(*) = 0 from public.profiles where display_name like '%@%';

select what, ok from checks;
select case when bool_and(ok) then 'ALL ACCESS CHECKS PASSED' else 'SOME CHECKS FAILED' end from checks;
