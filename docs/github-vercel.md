# GitHub and Vercel

GitHub stores the source and its history. Vercel builds and hosts the app from that repository. Supabase stores live property records, private checklist files, and owner/inspector logins.

## Store the source

Put this app directory at the root of the intended GitHub repository, with `package.json`, `app/`, and `supabase/` directly inside it. Repository source contains no real vendor directory or private property addresses. Configure any owner reference import separately as a server-only environment value.

Commit the source, `package-lock.json`, `.env.example`, and `vercel.json`. The included `.gitignore` excludes `.env` files containing real values, `.vercel/`, `node_modules/`, `.next/`, and TypeScript build caches. Do not upload the original onboarding workbook or calendar subscription URLs to the repository.

## Connect Vercel

1. In Vercel, create a new project and import the GitHub repository. Give the Vercel GitHub integration access to this repository if it is not listed.
2. Select **Next.js**. If the app is at the repository root, leave Root Directory at its default. Use the `build` script already in `package.json` and Node.js 22 or later.
3. Configure the variables below in Vercel before building the live workspace. Keep the Supabase secret key and cron secret as server secrets. Put actual values in Vercel, never in committed files. Existing variable names accept Supabase's current key formats.

| Variable                        | Purpose                                                               |
| ------------------------------- | --------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase project URL                                                  |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser publishable key (`sb_publishable_...`), or legacy anon key    |
| `SUPABASE_SERVICE_ROLE_KEY`     | Server-only secret key (`sb_secret_...`), or legacy service_role key  |
| `COHOST_OWNER_EMAIL`            | Exact email allowed into the live workspace                           |
| `NEXT_PUBLIC_APP_URL`           | Production HTTPS origin used for calendar export links                |
| `CRON_SECRET`                   | Random server secret of at least 32 characters for scheduled imports  |
| `COHOST_OWNER_REFERENCE_JSON`   | Optional server-only private property/contact import, never committed |

4. In the intended Supabase project, run migrations `001_cohost.sql` through `004_inspections.sql` from `supabase/migrations/` in numeric order. Apply only migrations not yet installed. Disable public signups and keep email confirmation enabled. In Supabase Auth URL Configuration, set Site URL to `https://YOUR-PRODUCTION-DOMAIN` and add the exact `https://YOUR-PRODUCTION-DOMAIN/account/setup` to Redirect URLs. Invite the owner through Supabase Auth and have them choose their password on the setup page. For inspector accounts, approve the email in the owner dashboard first, then send a separate Supabase Auth invitation to that email; the app does not send invitations. Trusted-server invitations/recovery requests should set `redirectTo` to that production setup URL. Dashboard emails that redirect to the root are forwarded to setup by the app. See [password setup and recovery](backend.md#password-setup-and-recovery).
5. Configure custom SMTP in Supabase Auth for real inspector invitation/recovery delivery. The default sender is restricted to the project's organization team. Follow [password setup and delivery](backend.md#password-setup-and-recovery), then deploy the app. If the final production origin differs from `NEXT_PUBLIC_APP_URL`, update that variable and redeploy. Environment-variable changes apply to subsequent builds.
6. Sign in, review the property/contact import, rename Lawton's provisional rooms, and configure the real listing feeds under Channel sync. Follow the two-way block tests in [backend setup](backend.md) before using the calendars for real bookings.

The included five-minute cron requires a Vercel plan that supports that interval. If using Hobby, remove the `crons` entry from `vercel.json` and use an external scheduler that sends `Authorization: Bearer <CRON_SECRET>` to `/api/cron/sync` every five minutes. Keep the secret out of the URL. A working scheduler is required for unattended imports.

Vercel's Git integration can build future pushes automatically. Keep the app in its own Vercel project so it does not replace an unrelated existing website. Production calendar export URLs must be reachable by Airbnb/Vrbo without a Vercel login challenge; the app protects private records with owner login and export feeds with private tokens.

## What remains separate

Creating the GitHub repository does not configure live login, a database, channel connections, or hosting. Those are complete only after their account setup and end-to-end verification. iCal polling still has delays and cannot guarantee zero double bookings.

References: [GitHub repository creation](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository), [Vercel GitHub deployments](https://vercel.com/docs/git/vercel-for-github), [Vercel environment variables](https://vercel.com/docs/environment-variables).
