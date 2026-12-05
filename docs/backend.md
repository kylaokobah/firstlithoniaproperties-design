# Live backend setup

CoHost runs Next.js server routes and Better Auth on Vercel. Neon PostgreSQL connected through Vercel stores accounts and business records; private Vercel Blob holds checklist evidence. GitHub stores source only. The demo uses synthetic browser-local data and does not synchronize booking channels.

## Database and configuration

Use `database/migrations` for the current schema. Apply pending migrations with the administrator's `DATABASE_URL_UNPOOLED` using the transaction/checksum runner in [database migrations](database-migrations.md). Create the restricted `cohost_runtime` role and apply `database/runtime-grants.sql`. Set `COHOST_DATABASE_URL` to that role's connection URL for application data and Better Auth. Do not deploy the migration administrator credential as the app's runtime credential.

The old `supabase/migrations` files are historical. They must not be applied to this database. No Supabase project, keys, Auth configuration, or Storage bucket is needed.

Set variables from [.env.example](../.env.example) and [GitHub/Vercel setup](github-vercel.md). `BETTER_AUTH_SECRET` needs at least 32 characters of random secret material. `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` should be the same canonical production HTTPS origin. Database/auth credentials, owner email, Blob credentials, optional scheduler secret, and owner-reference JSON are server-only. Only the app origin uses a `NEXT_PUBLIC_` variable.

Scope production credentials to Production. Previews and local live tests need independent test resources or demo mode. Changing the public origin requires a build; review setup and calendar links afterward.

## Accounts and authorization

`COHOST_OWNER_EMAIL` identifies the owner. First owner access creates Piedmont whole-home inventory and Lawton shared-room inventory with editable Room 1–3 names. Other staff must be approved inspectors; approval never grants booking, contacts, calendar, portfolio, cleaning, or laundry management access.

Follow [private account setup](accounts.md) for the owner's one-time link. The owner approves inspector names/emails in **Inspections → Approved inspectors** and shares generated setup links privately. Links expire after one hour, work once, and are replaced by newly generated links. Each person chooses a password of at least 12 characters. Disabling an inspector revokes sessions and outstanding setup links.

This flow uses owner attestation. It sends no email, needs no SMTP, and does not independently verify inbox ownership. Do not describe approval as proof that a verification email was delivered. There is no public signup, public reset-email flow, or separate hosted-auth dashboard.

Routes verify database-backed sessions and current permissions on each request. Cookie-authenticated writes require same-origin JSON. Role resolution happens before owner data loads. Inspection access includes the active assignment; draft, upload, download, submission, and review operations recheck authorization. Only the owner schedules, assigns, approves access, and reviews submissions. These are server/application boundaries; the PostgreSQL runtime role is a service identity rather than a database login for each person.

## Room setup

In **Furnished properties**, edit a property, enable **Allow individual room reservations**, then use **Add room** to enter each room name before choosing **Save property**. Each room needs a unique name of 1–80 characters; a property supports up to 30 rooms. Room mode requires at least one saved room. No room names or counts are inferred from the bedroom count.

Property details, room mode, existing room renames, and new rooms save atomically. Each room retains its stable ID, so bookings, cleaning visits, inspections, and calendar mappings remain attached. Omitting an existing room from a save does not delete it. Whole-property owner/maintenance blocks also cover rooms added later. Room changes share the physical property's transaction lock with booking and calendar changes. Existing room calendar connections and future room stays must be resolved before turning room mode off.

## Private owner-reference import

Actual property addresses and vendor contacts stay out of source. Optionally set `COHOST_OWNER_REFERENCE_JSON` privately to an object with `properties` and `contacts` arrays. Property records contain `name`, `location`, `bedrooms`, `bathrooms`, `shared`, and `color`. Contacts contain `name`, `category`, optional `company`, `phone`, `email`, `property_name`, `availability`, `rate`, and `notes`.

Referenced names must match exactly one existing workspace property. Unset configuration skips import without marking it complete, allowing later setup. Valid data imports once transactionally after owner authentication and does not overwrite later edits. Invalid data reports a setup error without returning the private value. See [source notes](source-notes.md).

## Inspection files

Keep the connected Blob store **private**. `BLOB_STORE_ID` selects it; deployed store authorization uses Vercel's integration. `BLOB_READ_WRITE_TOKEN` can provide a private local-development fallback. Never send the store credential to browser code. [Vercel private Blob storage](https://vercel.com/docs/vercel-blob/private-storage).

The server reserves a unique object path for the assigned inspector, then issues a short-lived direct-upload URL restricted to that path, selected MIME type, and selected size, with overwriting disabled. Browser file bodies go directly to Blob. PDF, JPEG, PNG, and WebP are supported up to 10 MB.

Completion fetches the private object and verifies its exact path, MIME type, size, and file signature before marking metadata uploaded. Pending files do not satisfy submission. The database transaction rechecks active assignment and editable state. A revisit requires evidence created and uploaded after the previous submission.

Downloads use a same-origin authenticated route that rechecks assignment and streams an attachment from private Blob with no-store headers. They are not public links or previously issued expiring read URLs. Submission snapshots and evidence identity remain immutable.

## Calendar connections and scheduling

Add each original listing calendar URL in **Channel sync**, then copy its CoHost export into the same listing's import setting. Map Airbnb rooms separately and Vrbo to the whole home. Review old direct cross-imports and native Airbnb linked-listing settings to avoid confusing mapping loops.

The private Vercel Schedule requests a sync every 15 minutes with a 15-minute jitter window. Verify actual private Function delivery and its stored execution receipt after deployment; the manifest is not proof it ran. See [scheduling](calendar-schedule.md). Optional GET `/api/cron/sync` supports a separately configured external scheduler/operator with `Authorization: Bearer <CRON_SECRET>`; the secret must be at least 32 characters and never appear in a URL. Native private delivery does not require this fallback secret.

Test non-bookable blocks in both directions, exact dates, room-to-home blocking, cancellation reconciliation, and a scheduled import before opening inventory. Last-success timestamps establish only CoHost's inbound fetch. Actual listing URLs are private configuration and are not included or activated by repository source.

New exports use `/api/calendar/<token>.ics` so the subscription URL ends in `.ics`, as required by [Airbnb calendar import](https://www.airbnb.com/help/article/99). Existing `/api/calendar/<token>` subscriptions continue to work with the same token. Both return the same availability-only calendar.

Production tokenized exports must be reachable by Airbnb/Vrbo without Vercel deployment authentication. Business APIs retain staff authentication independently.

## Removing a calendar connection

**Pause connection** stops imports and disables its export, while existing imported reservations continue to block availability. **Remove calendar** archives the connection and releases only that connection's imported internal blocks. Reservation IDs, original source information, labels, notes, and history remain stored; room calendars and unrelated reservations are unchanged. This does not cancel or change anything on Airbnb or Vrbo.

The owner can restore a connection from **Archived calendars**. It returns paused, with its successful-import timestamp cleared. Resume it and run a fresh valid import before its source blocks can return. Removal shares the property's database lock with booking creation and feed imports, invalidates pending sync leases, and is safe to repeat.

## Availability behavior

- Check-in is inclusive and checkout exclusive; same-day turnover is permitted.
- Whole-home bookings block all rooms. Room bookings block that room and whole-home availability; sibling rooms remain available.
- Direct bookings stop when any enabled calendar for the physical property has never imported, has an error, or last fetched more than 30 minutes ago. With no feeds, direct bookings are allowed. Owner blocks can close dates during feed failures, subject to collision checks.
- Direct reservations and owner blocks use the property's transaction advisory lock so concurrent requests cannot both reserve overlapping inventory.
- Imported events remain recorded even when they overlap another booking. Conflicts require channel-side resolution; imported reservations cannot be individually cancelled locally. Removing their connection releases its internal availability as described above.
- Imports use exclusive 90-second leases, checked again at commit. Changing an import URL invalidates its lease and freshness. A stale worker cannot mark a replacement connection healthy.
- Failed, incomplete, timed, recurring, or malformed feeds retain existing blocks. Missing events require two complete successful snapshots before release; explicit cancellations release immediately.
- Exports use 256-bit bearer tokens and contain availability only. They exclude the destination feed while retaining sibling-listing blocks. Rotate and replace the URL on the platform to revoke an old token. Disabled connections return 404 and stop importing while existing reservations remain blocking.
- The connector accepts standard official `airbnb.com/calendar/ical/` and `vrbo.com/icalendar/` HTTPS URLs. Arbitrary hosts, redirects, timed events, and recurring feeds are rejected.

**iCal cannot guarantee zero overbooking.** Platform polling controls when outgoing availability is consumed. A frequent inbound schedule cannot force immediate platform refresh. For multi-channel instant booking, use an approved API-connected channel manager as the availability authority and verify mappings. [Airbnb calendar sync](https://www.airbnb.com/help/article/99), [Vrbo calendar imports](https://help.vrbo.com/articles/How-do-I-import-my-iCal-or-Google-calendar).

## Verification

Run typecheck, tests, and a production build, then the isolated PostgreSQL and account scripts in [database verification](database-migrations.md) and [account verification](accounts.md). After deployment, test owner login, distinct inspectors' assignment isolation, denied owner APIs, deactivation/reassignment, setup-token redemption/replay, private PDF/photo uploads/downloads, cleaning completion, fresh revisit evidence, and immutable history.

Verify deployed schedule delivery and actual listing-feed round trips separately. Local tests, successful migrations, and a passing build do not establish those external integrations. This documentation describes implementation and setup; it does not assert deployment or real channel verification.
