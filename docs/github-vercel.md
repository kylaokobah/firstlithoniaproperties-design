# GitHub and Vercel

GitHub stores source and history at [kylaokobah/firstlithoniaproperties-design](https://github.com/kylaokobah/firstlithoniaproperties-design). Vercel builds and hosts the app. Neon PostgreSQL connected through Vercel stores records and Better Auth accounts; private Vercel Blob stores checklist files. Better Auth runs within the app, with no separate authentication dashboard.

## Source layout

Keep `package.json`, `app/`, `api/`, `database/`, and `vercel.json` at the repository root. Commit the lockfile, current migrations, scripts, documentation, and `.env.example`. The `.gitignore` excludes real environment files, `.vercel/`, dependencies, build output, and TypeScript caches.

Keep original onboarding documents, real addresses/vendor directories, calendar subscription URLs, credentials, setup links, and private environment values out of Git. Owner-reference data is a separate server-only secret. `supabase/migrations` is historical; current setup uses `database/migrations`.

## Project setup

1. Import the repository into its own Vercel project. Select Next.js, repository root, the existing `build` script, and a supported Node.js version of at least 22. Git integration can build later pushes automatically.
2. Connect Neon PostgreSQL through Vercel Marketplace and a **private** Blob store. Use the database administrator only for [migrations](database-migrations.md) and restricted runtime-role setup. Do not use its URL as the deployed runtime credential.
3. Configure the variables below. Scope production credentials to **Production**; previews use demo or independent test resources. Actual values belong in Vercel and ignored private local files.

| Variable | Purpose |
| --- | --- |
| `COHOST_DATABASE_URL` | Server-only restricted runtime connection for app records and Better Auth |
| `BETTER_AUTH_SECRET` | Server-only random authentication secret, at least 32 characters |
| `BETTER_AUTH_URL` | Canonical production HTTPS authentication/setup origin |
| `COHOST_OWNER_EMAIL` | Server-only exact email granted owner management access |
| `NEXT_PUBLIC_APP_URL` | Public production HTTPS calendar-export origin; match Better Auth's origin |
| `BLOB_STORE_ID` | Server-only identifier of the connected private Blob store |
| `BLOB_READ_WRITE_TOKEN` | Optional server-only local fallback; deployed store authorization uses Vercel integration |
| `CRON_SECRET` | Optional server-only secret, at least 32 characters, for external/manual GET sync |
| `COHOST_OWNER_REFERENCE_JSON` | Optional server-only private property/contact import |
| `DATABASE_URL_UNPOOLED` | Administrator URL for private migration/setup tooling; do not deploy as runtime credentials |

4. Follow [account setup](accounts.md) to provision the owner's private setup link. The owner chooses a password, approves inspectors, and shares their setup links privately. SMTP is not needed; approval attests the intended recipient rather than independently proving inbox ownership.
5. Deploy and verify the production origin. Keep both origin variables aligned after a domain change and rebuild after changing public variables. Verify actual private schedule delivery using [scheduling checks](calendar-schedule.md).
6. Review properties/contacts, rename Lawton's rooms, and add real feeds. Complete the two-way block/cancellation checks in [backend setup](backend.md) before relying on live availability.

The private Vercel Schedule requests calendar sync every 15 minutes with a 15-minute jitter window. The optional `/api/cron/sync` endpoint requires `Authorization: Bearer <CRON_SECRET>` for external/manual calls; keep its secret out of URLs. Native private schedule delivery does not require that fallback secret.

Airbnb/Vrbo must fetch tokenized production calendar URLs without a Vercel login challenge. Staff authentication protects business records, opaque tokens protect exports, and private file downloads require app authentication.

## Deployment verification

Repository upload, database provisioning, deployment, schedule delivery, and actual channel mapping are separate steps. Verify each against the real environment. A passing build does not establish runtime login, private file access, scheduled execution, or Airbnb/Vrbo round trips. iCal delays remain and cannot guarantee zero double bookings.

References: [Vercel GitHub deployments](https://vercel.com/docs/git/vercel-for-github), [environment variables](https://vercel.com/docs/environment-variables), [private Blob storage](https://vercel.com/docs/vercel-blob/private-storage).
