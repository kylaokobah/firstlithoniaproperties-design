import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import {
  getAuth,
  getAuthPool,
  accountOrigin,
  setupDelivery,
} from "../lib/auth";
import { setupToken } from "../lib/account-setup";
import { GET, POST } from "../app/api/auth/[...all]/route";
import { GET as access } from "../app/api/access/route";
import { GET as ownerState } from "../app/api/state/route";
import { getDataPool } from "../lib/server/postgres";

// Pinned Better Auth 1.7 rate-limit key format, used only to remove this fixture.
const rateLimitKey = (ip: string, path: string) => `${ip}|${path}`;

async function main() {
  if (process.env.COHOST_RUN_AUTH_CHECK !== "1")
    throw new Error("Explicitly enable the isolated authentication check.");
  const origin = accountOrigin();
  const email = `cohost-auth-check-${randomUUID()}@example.invalid`;
  const ip = `198.51.100.${randomInt(1, 255)}`;
  let userId: string | undefined;
  function request(
    method: string,
    path: string,
    payload?: unknown,
    cookie?: string,
    requestOrigin = origin,
  ) {
    return new Request(`${origin}/api/auth${path}`, {
      method,
      headers: {
        ...(method === "POST"
          ? { origin: requestOrigin, "content-type": "application/json" }
          : {}),
        "x-forwarded-for": ip,
        ...(cookie ? { cookie } : {}),
      },
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
    });
  }
  async function link() {
    const delivery = { email, url: undefined as string | undefined };
    await setupDelivery.run(delivery, () =>
      getAuth().api.requestPasswordReset({ body: { email } }),
    );
    assert.ok(
      delivery.url,
      "The private delivery callback must receive a setup link.",
    );
    const url = new URL(delivery.url);
    assert.ok(
      url.search === "",
      "Setup credentials must not travel in a request query.",
    );
    const token = setupToken(url.hash);
    assert.ok(
      token,
      "The setup page must understand the generated credential fragment.",
    );
    return token;
  }
  function sessionCookie(response: Response) {
    const values = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0]);
    assert.ok(
      values.some((value) => value.includes("session_token=")),
      "Sign-in must set a session cookie.",
    );
    return values.join("; ");
  }
  try {
    const created = await getAuth().api.createUser({
      body: {
        email,
        name: "Isolated authentication check",
        role: "user",
        data: { emailVerified: true },
      },
    });
    userId = created.user.id;
    for (const path of [
      "/admin/create-user",
      "/admin/impersonate-user",
      "/sign-up/email",
      "/request-password-reset",
    ])
      assert.equal(
        (await POST(request("POST", path, {}))).status,
        404,
        "Account administration must not be exposed publicly.",
      );
    assert.equal(
      (
        await POST(
          request(
            "POST",
            "/sign-in/email",
            {},
            undefined,
            "https://attacker.example",
          ),
        )
      ).status,
      403,
    );
    const token = await link();
    const password = `Auth-check-${randomBytes(24).toString("base64url")}`;
    assert.equal(
      (
        await POST(
          request("POST", "/reset-password", {
            token: "not-a-valid-setup-token",
            newPassword: password,
          }),
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await POST(
          request("POST", "/reset-password", { token, newPassword: password }),
        )
      ).status,
      200,
      "The generated fragment must redeem successfully.",
    );
    assert.equal(
      (
        await POST(
          request("POST", "/reset-password", { token, newPassword: password }),
        )
      ).status,
      400,
      "A setup link must work only once.",
    );
    const signedIn = await POST(
      request("POST", "/sign-in/email", { email, password }),
    );
    assert.equal(
      signedIn.status,
      200,
      "The approved account must be able to sign in.",
    );
    const cookie = sessionCookie(signedIn);
    const session = await (
      await GET(request("GET", "/get-session", undefined, cookie))
    ).json();
    assert.ok(
      session?.user?.id === userId && session.user.emailVerified === true,
      "The session must identify the provisioned, owner-attested account.",
    );
    const businessHeaders = { cookie };
    assert.equal(
      (
        await access(
          new Request(`${origin}/api/access`, { headers: businessHeaders }),
        )
      ).status,
      403,
      "An unapproved account must not acquire inspector access.",
    );
    assert.equal(
      (
        await ownerState(
          new Request(`${origin}/api/state`, { headers: businessHeaders }),
        )
      ).status,
      403,
      "A staff account must not receive the owner dataset.",
    );
    const replacement = await link();
    const newPassword = `Auth-check-${randomBytes(24).toString("base64url")}`;
    assert.equal(
      (
        await POST(
          request("POST", "/reset-password", {
            token: replacement,
            newPassword: newPassword,
          }),
        )
      ).status,
      200,
    );
    const revoked = await (
      await GET(request("GET", "/get-session", undefined, cookie))
    ).json();
    assert.ok(
      revoked === null,
      "Resetting a password must revoke previous sessions.",
    );
    assert.equal(
      (
        await POST(
          request("POST", "/sign-in/email", { email, password: newPassword }),
        )
      ).status,
      200,
      "The replacement password must work.",
    );
    const rateKeys = ["/sign-in/email", "/reset-password", "/get-session"].map(
      (path) => rateLimitKey(ip, path),
    );
    const limits = await getAuthPool().query(
      "SELECT count(*)::int AS count FROM auth_rate_limits WHERE key=ANY($1::text[])",
      [rateKeys],
    );
    assert.ok(
      limits.rows[0].count > 0,
      "Authentication rate limits must persist in PostgreSQL.",
    );
    console.log(
      "Authentication check passed: setup redemption/replay, login, session revocation, permission boundaries, CSRF and persistent rate limits.",
    );
  } finally {
    if (userId) {
      await getAuthPool().query(
        "DELETE FROM auth_verifications WHERE value=$1",
        [userId],
      );
      await getAuthPool().query(
        "DELETE FROM auth_users WHERE id=$1 AND email=$2",
        [userId, email],
      );
    }
    const keys = ["/sign-in/email", "/reset-password", "/get-session"].map(
      (path) => rateLimitKey(ip, path),
    );
    await getAuthPool().query(
      "DELETE FROM auth_rate_limits WHERE key=ANY($1::text[])",
      [keys],
    );
  }
}

main()
  .catch((error: unknown) => {
    // Assertions describe the failing check without printing credentials or response bodies.
    console.error(
      error instanceof assert.AssertionError
        ? error.message
        : "Authentication check failed. Check the database migration and private configuration.",
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await getAuthPool().end();
    } catch {}
    try {
      await getDataPool().end();
    } catch {}
  });
