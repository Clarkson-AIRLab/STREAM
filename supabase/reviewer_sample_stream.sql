-- Sample instrument stream for the directory reviewer account, so list_streams and get_scans return data.
-- The scans are made up (a lognormal coarse mode plus a little noise) and labelled synthetic.
-- 1. In Supabase: Authentication > Users > Add user, with a password, "Auto Confirm User" on.
-- 2. Put that user's email below and run this in the SQL Editor. Running it again replaces the sample stream.
do $$
declare
  v_email text := 'REVIEWER_EMAIL_HERE';
  v_user uuid; v_stream uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(v_email);
  if v_user is null then raise exception 'No user with the email %', v_email; end if;
  delete from public.streams where owner = v_user and name = 'Sample APS stream (synthetic)';
  insert into public.streams (owner, name, instrument, token_hash, last_scan_at)
  values (v_user, 'Sample APS stream (synthetic)', 'tsi-3321',
          encode(extensions.digest(extensions.gen_random_bytes(32), 'sha256'), 'hex'), date_trunc('minute', now()))
  returning id into v_stream;
  insert into public.scans (stream_id, t_start, t_end, data)
  select v_stream, t, t + interval '5 minutes',
         jsonb_build_object('weight', 'dN/dlogDp', 'synthetic', true,
           'd_um', (select jsonb_agg(round((0.542 * power(10, k / 32.0))::numeric, 4) order by k) from generate_series(0, 50) k),
           'y', (select jsonb_agg(round((n0 * 0.903 * exp(-0.5 * power(ln(0.542 * power(10, k / 32.0) / 1.6) / ln(1.7), 2) ) * (1 + 0.08 * sin(k * 7.0 + s)))::numeric, 3) order by k) from generate_series(0, 50) k))
  from (select s, date_trunc('minute', now()) - (24 - s) * interval '5 minutes' as t, 12 + 6 * sin(s / 4.0) as n0 from generate_series(1, 24) s) q;
end $$;
