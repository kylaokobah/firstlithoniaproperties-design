import test from "node:test";
import assert from "node:assert/strict";
import {
  assertMutationOrigin,
  browserAuthEndpointAllowed,
} from "../lib/server/auth-policy";
import { setupToken } from "../lib/account-setup";

const app = "https://workspace.example";
function write(headers: Record<string, string> = {}, method = "POST") {
  return new Request(`${app}/api/inspections`, { method, headers });
}

test("cookie-authenticated writes reject cross-origin form and JSON requests", () => {
  for (const origin of [
    "https://attacker.example",
    "https://workspace.example.attacker.example",
    "null",
    "",
  ]) {
    assert.throws(
      () =>
        assertMutationOrigin(
          write({ origin, "content-type": "application/json" }),
        ),
      /Open this workspace directly/,
    );
  }
  assert.throws(
    () =>
      assertMutationOrigin(
        write({ origin: app, "content-type": "text/plain" }),
      ),
    /application\/json/,
  );
  assert.throws(
    () =>
      assertMutationOrigin(
        write({
          origin: app,
          "content-type": "application/json",
          "sec-fetch-site": "cross-site",
        }),
      ),
    /Open this workspace directly/,
  );
});

test("same-origin browser writes are accepted and reads need no Origin header", () => {
  for (const method of ["POST", "PATCH", "DELETE"])
    assert.doesNotThrow(() =>
      assertMutationOrigin(
        write(
          {
            origin: app,
            "content-type": "application/json; charset=utf-8",
            "sec-fetch-site": "same-origin",
          },
          method,
        ),
      ),
    );
  assert.doesNotThrow(() =>
    assertMutationOrigin(new Request(`${app}/api/access`)),
  );
});

test("public auth handler cannot expose account creation, resets requests or administration", () => {
  for (const path of [
    "/admin/create-user",
    "/admin/impersonate-user",
    "/sign-up/email",
    "/request-password-reset",
    "/update-user",
    "/change-email",
    "/delete-user",
  ])
    for (const method of ["GET", "POST"])
      assert.equal(browserAuthEndpointAllowed(method, path), false);
  assert.equal(browserAuthEndpointAllowed("POST", "/sign-in/email"), true);
  assert.equal(browserAuthEndpointAllowed("POST", "/reset-password"), true);
  assert.equal(browserAuthEndpointAllowed("GET", "/get-session"), true);
  assert.equal(browserAuthEndpointAllowed("GET", "/sign-in/email"), false);
});

test("setup page accepts bounded fragment tokens and rejects malformed credentials", () => {
  const token = "aB_1234567890-abcdefghijk";
  assert.equal(setupToken(`#token=${token}`), token);
  for (const fragment of [
    "",
    "#type=recovery",
    "#token=short",
    "#token=%3Cscript%3E",
    `#token=${"a".repeat(257)}`,
  ])
    assert.equal(setupToken(fragment), null);
});
