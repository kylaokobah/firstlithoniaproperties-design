# CoHost

A private furnished-property management app built with Next.js, Supabase, and Vercel. It includes a public demo with synthetic reservations and a separate owner-authenticated live workspace.

## Included

- A cobalt, cream, and orange visual system based on the supplied presentation, with locally hosted League Spartan, Poppins, and Beth Ellen fonts. See [design notes](docs/design.md).
- Email/password login through Supabase Auth, with a server-verified owner email and a separate assigned-checklist workspace for approved inspectors.
- Piedmont whole-home inventory and Lawton shared-room inventory. Lawton's provisional Room 1–3 names are editable.
- Two-week property and room timeline, reservation list, upcoming arrivals, direct bookings, and owner/maintenance blocks.
- Whole-home/room overlap checks inside a database transaction. Check-out dates are exclusive.
- Private service-provider directory with an optional server-only owner import after authentication. Template placeholders and access credentials are excluded.
- Airbnb and Vrbo iCal imports, per-listing private exports, manual refresh, scheduled refresh endpoint, failure timestamps, link rotation, and visible imported-booking conflicts.
- New direct bookings are stopped when a configured enabled feed has failed, has never imported, or is more than 30 minutes old. Owner blocks still undergo overlap checks but can close dates while a feed is stale.
- Cleaning schedules by property and room, with cleaner assignment, arrival/finish times, checkout links, overlap indicators, and completion history.
- HappyNest laundry loads with current location, bag labels, pickup and return plans, actual movement dates, booking references, and unknown-versus-entered costs.
- Scheduled post-cleaning inspections, inspector assignment, editable checklist templates, draft responses, private checklist PDF/photo uploads, and owner approval or revisit requests. Inspectors can access only their own assignments.
- Mobile layouts, keyboard-accessible dialogs, and browser-local demo edits.
- A separate **All Properties** dashboard for furnished and unfurnished assets, service work orders, property taxes, county business licenses, state licenses, and other renewals. Furnished calendars remain the default workspace.
- Due-date views, provider assignments, nullable recorded amounts, completion history, and explicit creation of the next renewal with an editable proposed date.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open the printed local URL and choose **Explore the demo**. Without environment variables, real login is disabled and no real vendor data is sent to the browser. Demo changes are saved only in that browser and can be reset in Settings.

If a restricted macOS environment cannot start Turbopack's filesystem watcher, use:

```sh
WATCHPACK_POLLING=true npm run dev -- --webpack
```

## Configure and deploy

Store the app source in GitHub, then import that repository into a new Vercel project. The app directory should be the repository root. See [GitHub and Vercel setup](docs/github-vercel.md) for the connection steps and environment-variable list.

1. Connect a Supabase project and run migrations `001_cohost.sql` through `004_inspections.sql` from `supabase/migrations/` in numeric order. Apply only migrations not yet installed. Disable public signups and keep email confirmation enabled. In Auth URL Configuration, set Site URL to the production HTTPS origin and add the exact `https://YOUR-PRODUCTION-DOMAIN/account/setup` to Redirect URLs. Invite the owner through Supabase Auth; the verified invitation session opens the password setup screen. Set a password of at least 12 characters, then sign in normally. See the [account setup details](docs/backend.md#password-setup-and-recovery).
2. Copy `.env.example` to `.env.local` for local development, or set its variables in Vercel. Set `COHOST_OWNER_EMAIL` to the owner's actual email. Never expose the service-role key or cron secret with a `NEXT_PUBLIC_` prefix.
3. Import this source directory into Vercel as a Next.js project. Use a supported Node.js version. Set the environment variables before the production build and set `NEXT_PUBLIC_APP_URL` to the production HTTPS origin. Rebuild after changing public variables.
4. The included `vercel.json` requests a five-minute cron. This requires a Vercel plan that supports that interval. For Hobby, remove the `crons` entry and configure an external scheduler to call `/api/cron/sync` every five minutes with `Authorization: Bearer <CRON_SECRET>`. Do not expose the cron secret in the URL. Do not enable live multi-channel availability without a working scheduler.
5. Optionally configure the private server-only `COHOST_OWNER_REFERENCE_JSON` import described in `docs/source-notes.md`. Sign in, review property/contact details, rename Lawton's rooms, and add the actual listing iCal URLs under Channel sync. Add each private CoHost export URL back into its matching platform listing. Link related room/whole-home listings natively in Airbnb too.
6. Test non-bookable blocks in both directions before relying on the feeds for actual stays. Verify cancellation reconciliation, room-to-home blocking, and channel refresh behavior using the real listings.

Use the production origin for calendar exports. Airbnb/Vrbo must be able to fetch the tokenized calendar URL without a Vercel deployment-login challenge. The app itself protects private records with Supabase owner authentication; calendar export links carry their own private bearer tokens.

Full setup, security boundaries, and feed behavior are documented in `docs/backend.md`. Source import notes are in `docs/source-notes.md`.

## All Properties

The main workspace remains dedicated to furnished stays. The separate **All Properties** tab includes every registered property and supports unfurnished homes without putting them into booking calendars. Add a property, then record maintenance/service work and tax/license obligations against it. Changing a furnished property to another category is blocked while future reservations or active listing connections still depend on it.

Service records include provider, priority, status, requested/scheduled/completed dates, cost when known, and notes. Tax and renewal records include jurisdiction, reference number, due date, amount when known, optional document link, and recurrence. Completed/cancelled/inapplicable items remain in History and are excluded from open overdue counts. Completing a recurring item creates a next record only when explicitly selected, with a next due date supplied by the owner. It does not carry a prior payment, completed status, or proof into the next period.

Enter tax and license dates from the actual notice or issuing authority. The app records those dates; it does not determine which licenses apply, calculate taxes, verify a legal deadline, file a renewal, or send payments. Demo properties and portfolio deadlines are illustrative samples. Due dates for real properties start with owner input. No email or external reminder automation is enabled; the dashboard displays due and overdue items when opened.

Private vendor contacts and property addresses are supplied through a server-only environment value and stored behind owner authentication. They are excluded from repository source and the source archive. Keep actual environment values, calendar subscription URLs, the original workbook, installed dependencies, and build output out of Git.

## Cleaning and laundry

Open **Cleaning & laundry** from the furnished-rentals menu. Add cleaner visits with local Atlanta dates/times and optionally link a reservation checkout. The dashboard shows upcoming visits and checkouts still needing a turnover plan. Cleaner overlaps are flagged when both visits have entered start/end times; unknown durations are not guessed.

Laundry records default to HappyNest. Each record tracks its origin property/room, identifying bag or batch label, current location, planned pickup/return, actual pickup/return dates, booking reference, and optional cost. Dates passing do not change status automatically. Record the actual handoff when laundry is picked up or returned. Pickup/delivery windows can be recorded in Notes when an exact time is unknown. Returned loads, completed visits, and cancelled records remain in History.

These tools record arrangements made with your cleaner and HappyNest. Saving a record does not contact a provider, book a pickup, or send email. Live storage requires migration `003_turnovers.sql` and the existing owner authentication setup.

## Inspections

Open **Inspections** to approve an inspector's email and schedule a property or room visit. Link its cleaning visit to enforce the post-cleaning sequence. Scheduling remains available before cleaning finishes; checklist submission waits until the linked cleaning is marked completed. Visits without a linked cleaning do not have that automatic completion check.

An inspector signs into the same app with their own account and sees only assigned visits, property location, schedule, instructions, checklist, and their inspection files. They can save draft answers, record issues, and upload a completed checklist as PDF, JPEG, PNG, or WebP up to 10 MB. Submission requires every required answer, notes for issues or not-applicable answers, and an uploaded file. The owner reviews the submission and approves it or requests a revisit. Prior submission snapshots remain in the database.

Approving an email records access permission; it does not create a login or send an invitation. Invite each inspector separately in Supabase Auth using the approved email. They follow the email verification link and set their own password at `/account/setup`; no password is entered or stored by the property manager. Disabled or reassigned inspectors lose access to the affected records. A previously issued private download link can remain valid for its short expiry window.

Migration `004_inspections.sql` creates inspection tables and the private `inspection-checklists` storage bucket. It also replaces the legacy authenticated workspace bootstrap with a server-only owner bootstrap. Deploy the migration and application together. See [backend setup](docs/backend.md) for account and storage checks. Demo inspector preview uses synthetic data and browser-local files; it does not establish a live account.

## Calendar limits

**iCal cannot guarantee zero overbooking.** Airbnb and Vrbo poll exported calendars on their own schedules; a successful CoHost import does not mean either platform has read CoHost's outgoing availability. Even frequent app polling cannot remove that gap. For a multi-channel instant-booking operation, use an approved API-connected channel manager as the availability authority and test the listing mappings.

Vrbo supports exclusive-use whole-home listings. Individual rooms in a shared home should not be configured as Vrbo listings. This initial connector accepts standard official all-day Airbnb/Vrbo calendar URLs; timed, recurring, redirected, incomplete, or malformed feeds fail without releasing existing blocks. Missing reservations require two complete successful snapshots before their nights are released. Existing imported reservations remain blocking if a connection is paused.

Official references: [Airbnb calendar sync](https://www.airbnb.com/help/article/99), [Airbnb linked listings](https://www.airbnb.com/help/article/1864), [Vrbo calendar sync](https://help.vrbo.com/articles/How-do-I-import-my-iCal-or-Google-calendar), [Vrbo whole-property listings](https://partner.expediagroup.com/en-us/resources/blog/step-by-step-guide-how-to-list-your-property-on-vrbo), [Vercel cron plans](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing).

## Validation

```sh
npm run typecheck
npm test
npm run build
```

Calendar tests cover inventory collisions, checkout boundaries, parser failures, exports, secret URL restrictions, and import orchestration. An isolated PostgreSQL-compatible integration check also exercises the migration and database functions. Browser checks cover reservation rejection/creation/cancellation, contacts/search, room naming, Vrbo whole-home mapping, and responsive layouts.

Inspection tests cover role selection before owner data loads, owner-API denial for inspectors, assignment isolation, allowlist binding, checklist requirements, cleaning completion, upload validation, fresh revisit evidence, and immutable submission history. Local database and API stubs verify implemented access boundaries; hosted Auth and Storage still need the separate deployment checks described above.

The app has not yet been deployed to the user's Vercel account. Supabase-hosted authentication/RLS, actual Airbnb/Vrbo feeds, and production cron delivery remain to be tested after account setup. Embedded database tests and a successful build do not verify those external integrations.
