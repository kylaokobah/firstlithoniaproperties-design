import test from "node:test";
import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { rootCertificates } from "node:tls";
import { Client, type PoolConfig } from "pg";
import { postgresPoolConfig } from "../lib/server/postgres-config";

const publicCa = rootCertificates.find(pem => {
  const cert = new X509Certificate(pem), now = Date.now();
  return cert.ca && Date.parse(cert.validFrom) <= now && Date.parse(cert.validTo) > now;
})!;
assert.ok(publicCa, "The Node trust store must include a currently valid public CA.");
const digitalOcean = "postgresql://runtime:example-password@sample.db.ondigitalocean.com:25061/properties?sslmode=require";
const neon = "postgresql://runtime:example-password@sample-pooler.neon.tech/properties?sslmode=require&channel_binding=require";
// pg's parsed connection parameters are intentionally inspected here to catch
// regressions in its URL-overrides-explicit-ssl behavior without opening sockets.
function parameters(config: PoolConfig) {
  return (new Client(config) as Client & { connectionParameters: { ssl: PoolConfig["ssl"]; host: string; password: string } }).connectionParameters;
}

test("DigitalOcean's CA survives node-postgres URL parsing with full verification enabled", () => {
  for (const ca of [publicCa, publicCa.replace(/\n/g, "\\n")]) {
    const config = postgresPoolConfig("data", { NODE_ENV: "production", COHOST_DATABASE_URL: digitalOcean, COHOST_DATABASE_CA_CERT: ca });
    const tls = parameters(config).ssl;
    assert.equal(typeof tls, "object");
    assert.equal((tls as { ca: string }).ca, publicCa.trim());
    assert.equal((tls as { rejectUnauthorized: boolean }).rejectUnauthorized, true);
    assert.equal((tls as { checkServerIdentity?: unknown }).checkServerIdentity, undefined);
    assert.equal(new URL(config.connectionString!).searchParams.has("sslmode"), false);
  }
});

test("missing, invalid or non-certificate custom CAs fail without exposing connection secrets", () => {
  for (const ca of [undefined, "", "not a certificate", "-----BEGIN CERTIFICATE-----\ninvalid\n-----END CERTIFICATE-----", `${publicCa}\nprivate input`]) {
    assert.throws(() => postgresPoolConfig("auth", { COHOST_DATABASE_URL: digitalOcean, COHOST_DATABASE_CA_CERT: ca }), error => error instanceof Error && /COHOST_DATABASE_CA_CERT/.test(error.message) && !error.message.includes("example-password") && !error.message.includes("private input"));
  }
});

test("conflicting TLS URL settings cannot weaken verification or replace a configured CA", () => {
  for (const query of ["sslmode=disable", "sslmode=no-verify", "sslmode=prefer", "sslmode=verify-ca", "ssl=false", "ssl=0", "ssl=no-verify", "sslrootcert=/private/ca.pem", "sslcert=/private/client.pem", "sslkey=/private/key.pem", "uselibpqcompat=true", "sslmode=require&sslmode=no-verify", "SSLMode=disable", "sslmode=require&ssl=no-verify", "host=another.example", "hostaddr=127.0.0.1", "port=5433"]) {
    assert.throws(() => postgresPoolConfig("data", { COHOST_DATABASE_URL: `${digitalOcean.split("?")[0]}?${query}`, COHOST_DATABASE_CA_CERT: publicCa }), /TLS|hostname/);
  }
  assert.throws(() => postgresPoolConfig("data", { COHOST_DATABASE_URL: neon, NODE_TLS_REJECT_UNAUTHORIZED: "0" }), /verification/);
});

test("Neon URLs retain public trust, credentials and non-TLS parameters while rejecting TLS bypasses", () => {
  const config = postgresPoolConfig("auth", { COHOST_DATABASE_URL: neon });
  const client = parameters(config), tls = client.ssl as { ca?: string; rejectUnauthorized: boolean; checkServerIdentity?: unknown };
  assert.equal(tls.rejectUnauthorized, true); assert.equal(tls.ca, undefined); assert.equal(tls.checkServerIdentity, undefined);
  assert.equal(client.host, "sample-pooler.neon.tech");
  assert.equal(client.password, "example-password");
  assert.equal(new URL(config.connectionString!).searchParams.get("channel_binding"), "require");
  for (const mode of ["ssl=true", "ssl=1", "sslmode=verify-full"]) assert.equal((postgresPoolConfig("auth", { COHOST_DATABASE_URL: `${neon.split("?")[0]}?${mode}` }).ssl as { rejectUnauthorized: boolean }).rejectUnauthorized, true);
});

test("only non-production loopback development can use a connection without TLS", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    const url = `postgresql://runtime:test@${host}:5432/test`;
    assert.equal(postgresPoolConfig("data", { COHOST_DATABASE_URL: url, NODE_ENV: "development" }).ssl, false);
    assert.equal((postgresPoolConfig("data", { COHOST_DATABASE_URL: url, NODE_ENV: "production" }).ssl as { rejectUnauthorized: boolean }).rejectUnauthorized, true);
    assert.equal((postgresPoolConfig("data", { COHOST_DATABASE_URL: `${url}?sslmode=require`, NODE_ENV: "development" }).ssl as { rejectUnauthorized: boolean }).rejectUnauthorized, true);
  }
  assert.equal((postgresPoolConfig("data", { COHOST_DATABASE_URL: "postgresql://runtime:test@remote.example/test" }).ssl as { rejectUnauthorized: boolean }).rejectUnauthorized, true);
});

test("all four pools use small defaults and bound operator-provided connection limits", () => {
  const env = { COHOST_DATABASE_URL: neon };
  assert.deepEqual((["auth", "data", "calendar", "drafts"] as const).map(purpose => postgresPoolConfig(purpose, env).max), [2, 2, 1, 1]);
  const config = postgresPoolConfig("data", { ...env, COHOST_DATA_POOL_MAX: "3" });
  assert.equal(config.max, 3); assert.equal(config.idleTimeoutMillis, 20_000); assert.equal(config.connectionTimeoutMillis, 10_000);
  for (const invalid of ["", "0", "6", "100", "-1", "1.5", "2 clients", " 2 "]) assert.throws(() => postgresPoolConfig("data", { ...env, COHOST_DATA_POOL_MAX: invalid }), /COHOST_DATA_POOL_MAX/);
});

test("invalid database URLs produce a configuration error without echoing the original input", () => {
  for (const url of ["not a database URL: example-password", "https://runtime:example-password@sample.example/test", "postgresql:///test", "postgresql://sample.example/", "postgresql://sample.example/test#example-password"]) {
    assert.throws(() => postgresPoolConfig("data", { COHOST_DATABASE_URL: url }), error => error instanceof Error && /COHOST_DATABASE_URL/.test(error.message) && !error.message.includes("example-password"));
  }
});
