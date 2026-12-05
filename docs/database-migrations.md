# PostgreSQL database migrations

The live app uses a PostgreSQL database connected through Vercel. The browser calls authenticated application routes; it never receives a database connection string. Better Auth uses its own pool, while the property data pool preserves date strings and microsecond timestamps used for concurrency checks.

`database/migrations` is the current schema history. `supabase/migrations` is historical source material and must not be applied to this database. This schema starts a fresh PostgreSQL installation; it does not copy data from an existing Supabase project.

Keep `DATABASE_URL_UNPOOLED` in a private setup environment for migrations. `COHOST_DATABASE_URL` must use a separate, non-administrative runtime role. Neither variable may use the `NEXT_PUBLIC_` prefix or enter GitHub.

After the database has been provisioned and the private setup environment populated, run from the app directory:

```sh
node --env-file=.env.local scripts/migrate.mjs --dry-run
node --env-file=.env.local scripts/migrate.mjs
```

The dry-run executes pending migrations and rolls everything back. The normal command applies all pending migrations in one transaction. A PostgreSQL advisory lock prevents concurrent migration attempts from interleaving. Applied files receive SHA-256 checksums in `cohost_schema_migrations`; changing or removing an applied file stops subsequent runs. Add a new numbered file for every later schema change. Migrations are a setup operation and do not run automatically during application builds or requests.

Create the runtime role through SQL with a generated private password and no administrative membership, ownership, `CREATEROLE`, `CREATEDB`, or `BYPASSRLS`. Apply `database/runtime-grants.sql` with the migration administrator after creating `cohost_runtime`. That script grants only the tables and transactional functions required by the app, including Better Auth's own tables. Do not deploy the migration administrator connection as the runtime credential.

The runtime role is a service identity, not a staff account. Every route still verifies the Better Auth session and either the configured owner email or an active inspector assignment. Inspectors receive only assigned inspections. Calendar subscription URLs remain token protected and reachable without a staff login; their opaque tokens and imported channel URLs are private credentials.

Booking conflicts, property classification, calendar synchronization leases, renewal history, checklist validation, and evidence immutability remain PostgreSQL transaction/trigger rules. Keep these rules in the database when changing API routes. Do not replace their atomic functions with separate application queries.

After migration, exercise these rules against PostgreSQL with:

```sh
node --env-file=.env.local scripts/verify-database-invariants.mjs
```

This administrator-only check installs copies of migrations 001–005 in a disposable randomly named schema, exercises concurrent bookings and inspection lifecycle rules, and drops that schema afterward. It does not write production property records or change their permissions. Unit tests also check query parameter binding, mutation scope, RPC allowlists, migration history checksums, and rollback behavior.
