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

Migration `011_utilities.sql` adds property utility accounts and monthly invoice history. Utility routes require the owner session; inspectors cannot read financial records. One invoice per account and billing month is enforced in PostgreSQL, and edits compare the timestamp originally loaded by the form to prevent lost updates. Account/property/month identities cannot be reassigned. Column-specific runtime grants preserve administrator-imported source provenance. Imported amounts do not imply receipt, review, or payment; those remain explicit invoice fields. Monthly reminders are derived read-only from account billing days, with short months clamped to their final day. PostgreSQL records `schedule_start_month` when recurrence is enabled, using the current Atlanta month; the browser cannot backdate it. Removing the invoice day or archiving the account clears that boundary. Re-enabling begins in the new current month, while uninterrupted schedules retain their original boundary so older missing reviews remain visible.

Booking conflicts, property classification, calendar synchronization leases, renewal history, checklist validation, and evidence immutability remain PostgreSQL transaction/trigger rules. Keep these rules in the database when changing API routes. Do not replace their atomic functions with separate application queries.

Migration `012_utility_preferences.sql` stores private reminder recipient preferences and the administrator-imported workbook reconciliation report. Owner routes can update recipients; runtime credentials cannot edit imported provenance. Dashboard reminders are active after provider dates are entered. Email delivery is deferred until a sending service and domain are configured; saving recipients does not send email.

Migration `013_listing_links.sql` stores public Airbnb and Vrbo posting URLs separately from calendar connections. One active link is allowed per platform and property or room; archived links remain recoverable. Owner routes validate the posting URL, property and room scope, immutable identities, and the timestamp loaded by the edit form. Runtime credentials may update only the URL, label, and active status. Listing links do not change calendar synchronization or reservation availability.

Migration `014_operating_costs.sql` expands the existing invoice ledger to operating expense categories and monthly, two-month, quarterly, annual, and one-off billing cadences. Annual rate plans are stored separately from actual invoices, with explicit quote and funding classifications; mortgage escrow is excluded from a separate reserve calculation. Imported unassigned source expenses remain read-only. An owner-confirmed allocation uses one transaction and compares both source versions and the target invoices shown in the preview, preserving source history and resetting review/payment confirmation. Annual planning figures and tax/license reminders are never added to actual spending totals.

Migration `015_communications.sql` adds owner-only sales contacts, approved versioned templates, frozen cadence/recipient snapshots, actual-send/reply records, property playbooks, guest response drafts, and private outreach attachments. Sales contacts are separate from operational vendors. PostgreSQL serializes enrollment/preparation/outcome changes, stops future messages after a human reply or suppression, and keeps every draft separate from a sent event. Existing enrollments retain their original approved copy and recipient cohort when templates or contacts change. A private hourly Vercel Schedule prepares due drafts; it has no email transport or AI calls. Sending and mailbox reply synchronization remain unconnected until separately configured.

Migration `016_communications_ai_limits.sql` limits Claude generation to 30 requests per workspace per hour through an atomic database claim. Keys remain server-only environment variables. Generation reads confirmed company/property context and creates reviewed drafts; it never approves refunds or sends messages. Private PDF/PNG/JPEG outreach files use scoped signed uploads, verified bytes and owner-authenticated downloads. Copying formatted email does not attach the file to an external composer.

Migration `017_monthly_cash_reports.sql` adds private monthly property cash worksheets with individual income/refund entries and immutable report revisions. Only the transactional save function may write reports or append versions; runtime credentials cannot rewrite history. Income totals are derived from the individual ledger, source identities are property/workspace scoped, and saves check the loaded version. Cash movements, earned income, reserve transfers, owner support and unpaid obligations remain distinct. See `docs/monthly-cash-reporting.md` for calculation and completeness rules. PDF downloads require the owner session and an exact saved revision.

Migration `018_insurance_reviews.sql` adds property policy setup, mandatory annual coverage/date/premium reviews, immutable review snapshots, and separate owner acknowledgments of premium increases. Unknown dates or premiums remain incomplete; canceled, non-renewed, lapsed and expired policy records remain urgent. Runtime writes use scoped transactional functions and cannot rewrite review history. See `docs/insurance-reviews.md` for review and notification behavior.

After migration, exercise these rules against PostgreSQL with:

```sh
node --env-file=.env.local scripts/verify-database-invariants.mjs
```

This administrator-only check installs copies of migrations 001–005 in a disposable randomly named schema, exercises concurrent bookings and inspection lifecycle rules, and drops that schema afterward. It does not write production property records or change their permissions. Unit tests also check query parameter binding, mutation scope, RPC allowlists, migration history checksums, and rollback behavior.
