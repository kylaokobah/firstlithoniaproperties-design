import test from "node:test";
import assert from "node:assert/strict";
import { loadWorkspaceAccess } from "../lib/access";
import { demoState } from "../lib/demo";
test("inspector sign-in never requests the owner workspace dataset", async () => {
  const calls: string[] = [];
  const result = await loadWorkspaceAccess(async (path) => {
    calls.push(path);
    if (path !== "/api/access")
      throw new Error("Inspector attempted owner fetch");
    return {
      role: "inspector",
      email: "inspector@example.com",
      name: "Inspector",
    };
  });
  assert.deepEqual(calls, ["/api/access"]);
  assert.equal(result.state, null);
  assert.equal(result.role, "inspector");
});
test("owner data is fetched only after the account role is confirmed", async () => {
  const calls: string[] = [],
    state = demoState();
  const result = await loadWorkspaceAccess(async (path) => {
    calls.push(path);
    return path === "/api/access"
      ? { role: "owner", email: "owner@example.com" }
      : state;
  });
  assert.deepEqual(calls, ["/api/access", "/api/state"]);
  assert.equal(result.state, state);
});
test("unknown or incomplete access cannot fall back to owner access", async () => {
  for (const access of [
    { role: "admin", email: "test@example.com" },
    { role: "owner" },
    null,
  ]) {
    const calls: string[] = [];
    await assert.rejects(() =>
      loadWorkspaceAccess(async (path) => {
        calls.push(path);
        return access;
      }),
    );
    assert.deepEqual(calls, ["/api/access"]);
  }
});
