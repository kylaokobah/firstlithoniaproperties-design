// Node-only configuration shared with the standalone scheduled Functions.
// Do not add Next's server-only marker here: those Functions run outside Next.
// The Node TLS/crypto imports also prevent this module entering a browser bundle.
import { X509Certificate } from "node:crypto";
import { createSecureContext } from "node:tls";
import type { PoolConfig } from "pg";

export type PostgresPoolPurpose = "auth" | "data" | "calendar" | "drafts";
type Environment = Readonly<Record<string, string | undefined>>;
const poolSettings = {
  auth: { variable: "COHOST_AUTH_POOL_MAX", defaultMax: 2 },
  data: { variable: "COHOST_DATA_POOL_MAX", defaultMax: 2 },
  calendar: { variable: "COHOST_CALENDAR_POOL_MAX", defaultMax: 1 },
  drafts: { variable: "COHOST_DRAFTS_POOL_MAX", defaultMax: 1 },
} as const;

function certificateAuthority(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  const pem = value.trim().replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r\n/g, "\n");
  const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  if (pem.length > 65_536 || !blocks?.length || blocks.length > 10 || pem.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, "").trim())
    throw new Error("COHOST_DATABASE_CA_CERT must contain only valid PEM CA certificates.");
  try {
    const now = Date.now();
    for (const block of blocks) {
      const certificate = new X509Certificate(block);
      if (!certificate.ca || Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) <= now) throw new Error("Invalid CA");
    }
    createSecureContext({ ca: pem });
  } catch {
    throw new Error("COHOST_DATABASE_CA_CERT must contain currently valid PEM CA certificates.");
  }
  return pem;
}

/** Returns verified TLS settings without allowing URL options to replace pg's CA. */
export function postgresPoolConfig(purpose: PostgresPoolPurpose, env: Environment = process.env): PoolConfig {
  if (!env.COHOST_DATABASE_URL) throw new Error("COHOST_DATABASE_URL is not configured.");
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw new Error("Database connections require TLS certificate verification.");
  let url: URL;
  try {
    url = new URL(env.COHOST_DATABASE_URL);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || url.pathname.length < 2 || url.hash) throw new Error("Invalid URL");
  } catch {
    // URL parser errors can include the password-bearing input; never forward them.
    throw new Error("COHOST_DATABASE_URL must be a valid PostgreSQL URL.");
  }
  const seen = new Set<string>();
  let requestedTls = false;
  for (const [key, value] of [...url.searchParams]) {
    const name = key.toLowerCase();
    if (["host", "hostaddr", "port"].includes(name)) throw new Error("Put the database hostname and port in the URL authority, not query parameters.");
    if (!name.startsWith("ssl") && name !== "uselibpqcompat") continue;
    if (key !== name || seen.has(name)) throw new Error("Database TLS URL options must be unique and use lowercase names.");
    seen.add(name);
    if ((name === "sslmode" && ["require", "verify-full"].includes(value)) || (name === "ssl" && ["true", "1"].includes(value))) {
      requestedTls = true;
      url.searchParams.delete(key);
      continue;
    }
    throw new Error("Use verified database TLS; remove conflicting TLS URL options and supply a CA through COHOST_DATABASE_CA_CERT.");
  }
  const ca = certificateAuthority(env.COHOST_DATABASE_CA_CERT);
  if (url.hostname.toLowerCase().endsWith(".db.ondigitalocean.com") && !ca)
    throw new Error("DigitalOcean database connections require COHOST_DATABASE_CA_CERT.");
  const localDevelopment = env.NODE_ENV !== "production" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const setting = poolSettings[purpose], configured = env[setting.variable];
  if (configured !== undefined && !/^[1-5]$/.test(configured)) throw new Error(`${setting.variable} must be an integer from 1 to 5.`);
  return {
    connectionString: url.toString(),
    ssl: localDevelopment && !ca && !requestedTls ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: configured === undefined ? setting.defaultMax : Number(configured),
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  };
}
