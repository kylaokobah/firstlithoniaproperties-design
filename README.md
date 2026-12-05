# CoHost

A private property-management app built with Next.js and hosted on Vercel. GitHub stores the source; Neon PostgreSQL connected through Vercel stores property records and accounts; Better Auth runs inside the app; private Vercel Blob stores inspection evidence. No Supabase account is required.

The main workspace manages furnished stays. A separate **All Properties** tab tracks furnished and unfurnished assets, service work, taxes, and license renewals. The public demo uses synthetic data and browser-local edits.

## Included

- Cobalt, cream, and orange styling from the supplied presentation, with locally hosted League Spartan, Poppins, and Beth Ellen fonts. See [design notes](docs/design.md).
- Private email/password accounts, owner management access, and an assigned-checklist workspace for approved inspectors. No public signup or shared password is required.
- Piedmont whole-home inventory and Lawton shared-room inventory, with editable Room 1–3 names.
- Two-week property/room calendar, reservation list, arrivals, direct bookings, and owner/maintenance blocks. Whole-home and room conflicts are checked atomically; checkout dates are exclusive.
- Private vendor contacts and an optional server-only property/contact import.
- Airbnb/Vrbo iCal imports, private availability exports, manual and scheduled refresh, sync status, export-link rotation, and visible imported-booking conflicts.
- Direct-booking protection when a property's enabled feed has failed, never synced, or is more than 30 minutes old. Owner blocks can still close inventory, subject to overlap checks.
- Cleaning schedules by property/room, cleaner assignment, start/finish times, related checkout, completion history, and overlap indicators.
- HappyNest laundry tracking: bag labels, current location, planned and actual pickup/return dates, booking references, and optional recorded costs.
- Scheduled post-cleaning inspections, assignments, checklists, draft answers, PDF/photo evidence, owner approval, and revisit requests. Inspectors see only their own assignments.
- Service work orders and property-tax, county-license, state-license, insurance, and other obligations. Due-date views retain history and create a next renewal only when explicitly selected.
- Responsive layouts, keyboard-accessible dialogs, and resettable browser-local demo edits.

## Run locally

Use Node.js 22 or later:

```sh
npm ci
npm run dev
```

Choose **Explore the demo** at the printed local URL. Without live configuration, the app uses synthetic data. Demo edits stay in that browser and can be reset in Settings. If a restricted macOS environment cannot start the watcher, use `WATCHPACK_POLLING=true npm run dev -- --webpack`.

For live local tests, copy `.env.example` to ignored `.env.local` and use a separate test database and private Blob store. Keep production credentials scoped to Vercel's Production environment; previews should use the demo or independent test resources.

## Configure and deploy

The source repository is [kylaokobah/firstlithoniaproperties-design](https://github.com/kylaokobah/firstlithoniaproperties-design). Follow [GitHub/Vercel setup](docs/github-vercel.md) and [backend setup](docs/backend.md).

1. Connect Neon PostgreSQL through Vercel and a **private** Vercel Blob store. Apply current `database/migrations` with the migration administrator, then provision the restricted runtime role. See [database migrations](docs/database-migrations.md). The `supabase/migrations` directory is historical and must not be applied to this database.
2. Configure the server-only runtime database URL, Better Auth secret and origin, owner email, and Blob store identifier. Set `NEXT_PUBLIC_APP_URL` to the same production HTTPS origin. Never commit real environment values, setup links, database passwords, or listing feed URLs.
3. Provision the owner's private one-time setup link using [account setup](docs/accounts.md), then let the owner choose their password. Under **Inspections → Approved inspectors**, approve each inspector and share their generated setup link privately. CoHost sends no invitation email and needs no SMTP; approval is owner attestation, not an independent inbox-ownership check.
4. Deploy and verify owner login, inspector access, private uploads/downloads, and scheduled-sync delivery. The private Vercel Schedule requests a run every 15 minutes with a 15-minute jitter window; configuration alone does not establish delivery. See [scheduling](docs/calendar-schedule.md).
5. Review the optional private reference import, rename Lawton's rooms, and add actual listing URLs under **Channel sync**. Map each Airbnb room separately and each Vrbo connection to the whole home. Add each CoHost export back to its matching listing.
6. Test non-bookable blocks in both directions, room-to-home blocking, cancellation reconciliation, and scheduled imports before relying on the channels for stays. Real Airbnb/Vrbo feeds are private configuration and are not included or activated by the repository.

Airbnb/Vrbo must be able to fetch production calendar export URLs without a Vercel deployment-login challenge. Business records use staff authentication; calendar exports use their own opaque bearer tokens.

## Property operations

**All Properties** holds every asset without adding unfurnished properties to rental calendars. Reclassification is blocked while future reservations or enabled listing connections depend on a furnished property. Service records hold provider, priority, status, dates, optional cost, and notes. Obligations hold jurisdiction, reference, due date, optional amount/document link, and recurrence. Completion preserves history; a next renewal requires an explicit choice and date. Enter tax/license dates from the actual notice or authority. The app records these dates; it does not file renewals, send payments, or determine which licenses apply.

**Cleaning & laundry** uses local Atlanta dates and times. Record cleaner arrangements and laundry handoffs explicitly; passing a scheduled date does not mark cleaning complete or laundry returned. Cleaner overlaps require entered start/end times. Saving a record does not book a provider, contact HappyNest, or send email.

**Inspections** schedules property/room visits after cleaning. With a linked cleaning, submission waits until it is completed. Inspectors can save answers and upload PDF, JPEG, PNG, or WebP evidence up to 10 MB. Submission requires every required answer, notes for issues/not-applicable answers, and a verified uploaded file belonging to that inspector. Each revisit requires fresh evidence. Submission snapshots and evidence identity remain immutable. The owner approves or requests a revisit; deactivated or reassigned inspectors lose current access. See [accounts](docs/accounts.md) and [backend boundaries](docs/backend.md).

## Calendar limits

**iCal cannot guarantee zero overbooking.** A successful CoHost import does not mean Airbnb or Vrbo has fetched outgoing availability. Their polling delays remain even when CoHost refreshes often. For multi-channel instant booking, use an approved API-connected channel manager as the availability authority and test listing mappings. [Airbnb calendar sync](https://www.airbnb.com/help/article/99), [Vrbo calendar sync](https://help.vrbo.com/articles/How-do-I-import-my-iCal-or-Google-calendar).

Vrbo connections in this app cover exclusive-use whole homes; Lawton's individual shared rooms belong on separately mapped Airbnb listings. This connector accepts standard official all-day feeds. Timed, recurring, redirected, incomplete, or malformed feeds fail without releasing existing blocks. Missing events require two complete successful snapshots before release; paused connections retain existing reservations. See [availability details](docs/backend.md#availability-behavior).

## Validation

```sh
npm run typecheck
npm test
npm run build
```

Tests cover collisions, parser/export behavior, query parameterization, migration checksums/rollback, account boundaries, checklist requirements, and uploads. Administrator-only scripts separately exercise real PostgreSQL invariants and database-backed accounts with isolated fixtures; see [database verification](docs/database-migrations.md) and [account verification](docs/accounts.md).

A passing build does not verify deployment, schedule delivery, real listing mappings, or external polling. Verify those after deployment. Keep real property addresses, vendor details, original source documents, credentials, and setup links outside public source and archives.
