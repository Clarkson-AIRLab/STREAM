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

## Setting up the project (once, by the lab)

1. **Account.** At supabase.com, sign up with a lab-owned login (a shared lab
   email or the lab's GitHub account), not a personal one. Make an
   organization "Clarkson AIRLab" on the Free plan, then a project named
   `stream` in region *East US (North Virginia)*. Keep the database password
   in the lab's password manager.
2. **Scheduled cleanup.** Database → Extensions → enable `pg_cron`.
3. **Tables and rules.** SQL Editor → New query → paste all of
   `migrations/20261215000000_init.sql` → Run. It should finish with no
   errors.
4. **Sign-in with GitHub.**
   - On GitHub: the Clarkson-AIRLab organization → Settings → Developer
     settings → OAuth Apps → New OAuth App. Homepage
     `https://clarkson-airlab.github.io/STREAM`; callback
     `https://<project-ref>.supabase.co/auth/v1/callback` (the project ref is
     in the project's URL).
   - In Supabase: Authentication → Sign In / Providers → GitHub → paste the
     client ID and secret → enable.
   - Authentication → URL Configuration: Site URL
     `https://clarkson-airlab.github.io/STREAM/`; add the same address under
     Redirect URLs.
   - ORCID is not one of Supabase's built-in providers. It can be added later
     as a custom OpenID Connect provider if people need it.
5. **Ingest function.** Install the Supabase CLI, then from a clone of this
   repository:
   ```
   supabase login
   supabase link --project-ref <project-ref>
   supabase functions deploy ingest --no-verify-jwt
   ```
   (`--no-verify-jwt` is intended: a bridge proves itself with its stream
   token, not a user sign-in.)
6. **Live channels.** Realtime → Settings: turn off *Allow public access*, so
   live scans go only to people allowed to read the stream.
7. **Send the page's two values** to whoever is wiring the page: the Project
   URL and the *anon* (publishable) key, from Project Settings → API. Both
   are meant to be public. **Never share the service_role key or the
   database password**, and never put them in the repository.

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
