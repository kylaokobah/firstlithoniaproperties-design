# Runtime PostgreSQL connections

All four runtime pools use `lib/server/postgres-config.ts`: Better Auth, application data, calendar synchronization, and communication draft preparation. Initialization remains lazy, so builds do not open database connections. Better Auth retains its own date parsers; business pools retain their existing lossless date/timestamp parsing.

`COHOST_DATABASE_URL` is a server-only restricted-runtime URL. Put the hostname and port in the URL authority. Runtime can use a DigitalOcean transaction-pool endpoint; use the direct administrator endpoint only in the private migration/setup environment. Never expose either credential through `NEXT_PUBLIC_` or commit real values.

For DigitalOcean, set `COHOST_DATABASE_CA_CERT` to the CA PEM downloaded for that cluster. Multiline PEM and literal `\n` escapes are accepted. Certificates must parse as currently valid CA certificates. The TLS client verifies both the server certificate chain and hostname. A missing DigitalOcean CA, malformed certificate, disabled Node verification, or conflicting TLS URL setting stops the connection configuration. This check validates CA format and validity; the connection handshake verifies the actual server chain.

For Neon/public-CA PostgreSQL, leave the custom CA empty. System trust and hostname verification remain enabled. URLs containing `sslmode=require`, `sslmode=verify-full`, or `ssl=true` are supported: the helper removes those query options and supplies explicit verified `ssl` settings. This prevents node-postgres connection-string parsing from replacing the configured CA. URL file certificates, `uselibpqcompat`, `sslmode=no-verify`, disabled TLS, and weaker/conflicting modes are rejected. Plaintext is allowed only for a loopback development URL with no TLS request and no custom CA; Production always uses verified TLS.

| Runtime pool | Environment override | Default maximum |
| --- | --- | --- |
| Better Auth | `COHOST_AUTH_POOL_MAX` | 2 |
| Application data | `COHOST_DATA_POOL_MAX` | 2 |
| Calendar schedule | `COHOST_CALENDAR_POOL_MAX` | 1 |
| Communication drafts | `COHOST_DRAFTS_POOL_MAX` | 1 |

Overrides must be integers from 1 to 5. Each pool releases idle clients after 20 seconds and bounds connection acquisition at 10 seconds. These limits apply per Function instance, not globally. Several warm instances can exceed a small cluster's connection limit when connected directly. For a 22-connection cluster, separately configure a shared transaction pool with a 10-server-connection limit and retain headroom for administration, monitoring, migrations, and provider-reserved connections. Retire old deployments and avoid running production previews against this database. Updating environment values requires a new deployment.

The current runtime is compatible with transaction pooling: explicit transactions retain one checked-out client through commit/rollback; advisory locks are transaction-scoped; query calls use unnamed parameterized statements. There are no runtime session advisory locks, temporary tables, `LISTEN` listeners, session `SET` commands, or named prepared statements. Better Auth's Kysely PostgreSQL driver also executes unnamed query text and pins transactions to a checked-out client. Future features using session state must be reviewed before using this endpoint. Migrations and isolated database verification scripts should continue using the direct setup connection.

The shared helper uses Node TLS/crypto modules and is imported only from server modules and standalone private scheduled Functions. Next-specific entry points retain their `server-only` guards; the standalone Functions do not use Next's marker package. Do not import this helper from Client Components.
