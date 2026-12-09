# Cloud Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Copy `.env.example` → `.env.local` and paste **Project URL**, **Publishable key** (`sb_publishable_…`), and **Secret key** (`sb_secret_…`, server/tests only).
3. Add database password for one-command setup (Dashboard → **Settings → Database**):

   ```
   SUPABASE_DB_PASSWORD=your-db-password
   ```

   (in `.env.local`, gitignored)

4. Push migrations + seed owner (no Supabase CLI login required):

   ```bash
   pnpm setup:cloud
   ```

   Or CLI: `supabase login` → `link --project-ref YOUR_PROJECT_REF` → `db push`.

   Manual fallback: paste `supabase/cloud-all-migrations.sql` into the SQL Editor. That file is only for a **fresh** project; its `create table` statements fail on an existing database.

   Existing project: run only the migration files that are missing. The typed-goals upgrade is `supabase/cloud-upgrade-goal-types.sql` and the default money categories upgrade is `supabase/cloud-upgrade-money-categories.sql` (both safe to re-run).

5. In the SQL editor, set the allowlisted owner (if `seed.sql` was not run):

   ```sql
   update public.app_singleton
   set allowed_owner_email = 'you@yourdomain.com'
   where id = 1;
   ```

6. **Auth → URL configuration**: add `http://localhost:3000/**` (and your production URL) to redirect URLs. Site URL: `http://localhost:3000`.

7. **Auth → Sessions**: set **JWT expiry** to `604800` (7 days, the maximum Supabase allows). Keep **Refresh token rotation** on. The login cookie already lasts 400 days, so this setting is the only thing that caps how long a session stays signed in. `supabase/config.toml` sets the same value for a local stack; for the cloud project use the dashboard, or `supabase config push` with a logged-in CLI.

8. `pnpm dev` → sign up once with `ALLOWED_OWNER_EMAIL`.

Integration tests need real keys in `.env.test` or `SUPABASE_SKIP=1`. Never commit filled `.env*` files.