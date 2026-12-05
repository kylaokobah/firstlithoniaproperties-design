# Private accounts

CoHost runs Better Auth inside the Vercel app. Accounts, password hashes, sessions, setup tokens, and login rate limits are stored in the connected PostgreSQL database. There is no public signup or separate authentication dashboard.

The configured `COHOST_OWNER_EMAIL` is the only owner. Every other permitted account must have active inspector approval and can see only its assigned inspections. Better Auth’s administrator role is used for provisioning; it does not replace the application’s owner and assignment checks.

## First owner

After applying `database/migrations`, set `COHOST_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `COHOST_OWNER_EMAIL` in the private environment. `BETTER_AUTH_URL` is the canonical HTTPS app origin. Use a separate migration credential for migrations, never for the running app.

Run from the app directory with the bundled or installed Node runtime:

```sh
COHOST_OWNER_SETUP_FILE=/absolute/private/path/owner-setup.txt node --conditions=react-server --env-file=.env.local --import tsx scripts/bootstrap-owner.ts
```

The script saves a one-time setup link in the specified private file with owner-only permissions. It prints the file path, never the link or account email. Open the link privately and choose a password. Remove the private file after use. Keep it outside the Git repository and source ZIP. Rerunning this script replaces outstanding setup links for the owner.

## Inspector invitations and recovery

Under **Inspections → Approved inspectors**, approve the person’s name and email. CoHost creates their account and shows a private setup link. Share this link directly with the intended person. They choose their password on the app’s setup page.

**Create setup link** generates a replacement for an existing active inspector; use it when a link expires or a password needs recovery. Links expire after one hour and work once. Creating a replacement invalidates earlier links. Disabling inspector access also revokes their sessions and outstanding setup links. Re-enabling approval does not restore old sessions.

This is an owner-attested invitation process. Approval confirms that the owner intends this person to have access; CoHost does not send email or independently prove inbox ownership. Do not approve an unfamiliar address or share a setup link in a public channel.

## Security boundaries

- Server routes verify the database-backed session and current owner or inspector permissions for each request. Inspector access is resolved before any owner dataset is requested.
- Cookie-authenticated writes require a same-origin request with JSON content type. Public authentication routes allow sign-in, sign-out, setup-token redemption, session lookup, and health checking only.
- Browser callers cannot invoke signup, user administration, email changes, or password-reset requests. Setup links are generated only through owner-authorized routes or the private bootstrap script.
- Setup tokens travel in URL fragments, are removed from browser history after opening, and are stored as hashed identifiers in the database. Link responses use `Cache-Control: no-store`.
- Tokenized channel calendar exports and secret-protected calendar sync jobs remain independent of app login so Airbnb and Vrbo can access the feeds.

Authentication configuration lives in `lib/auth.ts`; owner and inspector authorization remains in `lib/server/db.ts` and `lib/server/inspections.ts`. Do not add credentials to public source or client-visible environment variables.

## Verification

Run the normal test suite for same-origin checks, account endpoint restrictions, fragment parsing, and inspector-first access resolution. After migrations, this explicit integration check creates one isolated `example.invalid` account, exercises the real database-backed authentication flow, and removes its fixtures:

```sh
COHOST_RUN_AUTH_CHECK=1 node --conditions=react-server --env-file=.env.local --import tsx scripts/verify-auth.ts
```

It checks setup-token redemption and replay, sign-in, session lookup and revocation, blocked administration and signup routes, denied access for unapproved staff, CSRF rejection, and persistent rate limits. It does not change the owner’s password and does not print passwords, setup links, or cookies.
