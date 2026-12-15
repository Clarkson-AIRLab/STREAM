# STREAM backend (Supabase)

The backend adds sign-in, a shared library and saved setups, and live
instrument streams. The page itself stays on GitHub Pages. Choices made so
far: the lab owns the project; everything is private unless its owner shares
it; stored raw scans are kept 3 years; the APS streams first, through files
exported by Aerosol Instrument Manager.

| Path | What it is |
|---|---|
| `migrations/20261215000000_init.sql` | Tables, access rules, stream tokens, 3-year cleanup |
| `functions/ingest/index.ts` | Receives scans from a bridge, stores them, sends them live |
| `tests/` | Runs the migration on plain PostgreSQL and checks who can see what |

## The lab's project

Project **AIR lab STREAM** (organization *AIR lab*, region us-east-1). Its
public address and publishable key are in `project.json`; both are meant to be
public. Never share or commit the secret key or the database password.

Done (Dec 14, 2026):
- the three migrations in `migrations/` are applied;
- `pg_cron` is on, and the nightly 3-year cleanup is scheduled;
- the `ingest` function is deployed (no JWT check: the stream token is the check);
- access rules were tested on the live project with two throwaway users
  (rolled back): owners see their streams, scans and setups; other users and
  visitors see nothing private; the token hash cannot be read.

Still to do in the dashboard (needs a person signed in):
1. **Sign-in with GitHub.**
   - GitHub: Clarkson-AIRLab organization → Settings → Developer settings →
     OAuth Apps → New OAuth App. Homepage
     `https://clarkson-airlab.github.io/STREAM`; callback
     `https://nsqwcgivsbbscwpmakev.supabase.co/auth/v1/callback`.
   - Supabase: Authentication → Sign In / Providers → GitHub → paste the
     client ID and secret → enable.
   - Authentication → URL Configuration: Site URL
     `https://clarkson-airlab.github.io/STREAM/`; add the same under Redirect URLs.
   - ORCID is not built in; it can be added later as a custom OpenID Connect provider.
2. **Private live channels.** Realtime → Settings: turn off *Allow public
   access*, so live scans go only to people allowed to read the stream.

To set up a new project from scratch instead, apply the files in
`migrations/` in order (SQL Editor or `supabase db push`), enable `pg_cron`
first, and deploy the function with
`supabase functions deploy ingest --no-verify-jwt`.

## Making a stream for an instrument

Once the page has sign-in, a signed-in user makes a stream from the page and
gets its token once. Until then, the same thing from the SQL Editor after you
have signed in once (replace the email):

```sql
select set_config('request.jwt.claim.sub',
  (select id::text from auth.users where email = 'you@clarkson.edu'), false);
select * from public.create_stream('AIRlab APS', 'tsi-3321');
```

Run both lines together. Copy the `token` into the bridge's settings file
(see `../bridge/README.md`). It is not shown again; `rotate_stream_token`
gives a new one if it is lost.

## Who can see what

- Setups, library entries and streams are **private** to their owner by
  default. The owner can set them to *shared* (people listed in
  `setup_members` / `stream_members`) or *public*.
- Scans and live data follow their stream. Only the ingest function writes
  scans; owners can delete them.
- A stream's token is stored only as a SHA-256 hash, which no user can read.
- Scans older than 3 years are deleted every night at 03:17 UTC.

## Checking the migration locally

With PostgreSQL 14+ installed:

```
PGHOST=localhost PGUSER=postgres sh supabase/tests/run_local.sh
```

It loads a small stand-in for Supabase's own schemas, runs the migration, and
checks 18 access rules (ending `ALL ACCESS CHECKS PASSED`).
