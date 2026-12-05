import test from "node:test";
import assert from "node:assert/strict";
import { createCalendarScheduleHandler } from "../lib/server/calendar-schedule";
import {
  assertCronAuthorization,
  runCalendarSync,
} from "../lib/server/calendar-sync-task";
import { DatabaseClient } from "../lib/server/postgres-query";
import { HttpError } from "../lib/server/http";

function dispatch(
  executionId = "schx_test",
  overrides: Record<string, string> = {},
) {
  return new Request("https://private-function.invalid", {
    method: "POST",
    headers: {
      "ce-specversion": "1.0",
      "ce-type": "com.vercel.schedule.v1beta",
      "ce-source": "/schedule/default/calendar-sync",
      "ce-id": executionId,
      "ce-vssscheduleid": "sch_test",
      "ce-vssschedulename": "calendar-sync",
      "ce-vssnamespace": "default",
      "ce-vssscheduledat": "2026-12-04T12:15:00.000Z",
      "ce-vssschedulesource": "static",
      "ce-vssexpression": "*/15 * * * *",
      ...overrides,
    },
  });
}

test("the SDK rejects missing or malformed schedule metadata before accessing the database", async () => {
  let calls = 0;
  const handler = createCalendarScheduleHandler({
    claim: async () => {
      calls++;
      return true;
    },
    run: async () => {
      calls++;
      return { synced: 0, failed: 0, skipped: 0 };
    },
    environment: () => "production",
    log: () => {},
  });
  for (const request of [
    new Request("https://private-function.invalid", { method: "POST" }),
    dispatch("schx_test", { "ce-type": "forged-event" }),
    dispatch("schx_test", { "ce-vssscheduledat": "not-a-date" }),
  ]) {
    assert.equal((await handler(request)).status, 400);
  }
  assert.equal(calls, 0);
});

test("only the expected static schedule can run and Preview cannot touch production calendars", async () => {
  let calls = 0;
  const dependencies = {
    claim: async () => {
      calls++;
      return true;
    },
    run: async () => {
      calls++;
      return { synced: 0, failed: 0, skipped: 0 };
    },
    environment: () => "production",
    log: () => {},
  };
  const variants: Record<string, string>[] = [
    { "ce-vssschedulename": "another-job" },
    { "ce-vssnamespace": "another-namespace" },
    { "ce-vssschedulesource": "dynamic" },
  ];
  for (const overrides of variants) {
    await assert.rejects(
      createCalendarScheduleHandler(dependencies)(
        dispatch("schx_test", overrides),
      ),
      /Unexpected calendar schedule/,
    );
  }
  const preview = createCalendarScheduleHandler({
    ...dependencies,
    environment: () => "preview",
  });
  assert.equal((await preview(dispatch())).status, 200);
  assert.equal(calls, 0);
});

test("a committed execution receipt suppresses duplicate and concurrent snapshot application", async () => {
  const receipts = new Set<string>();
  let runs = 0;
  const handler = createCalendarScheduleHandler({
    claim: async (metadata) => {
      if (receipts.has(metadata.executionId)) return false;
      receipts.add(metadata.executionId);
      return true;
    },
    run: async () => {
      runs++;
      return { synced: 1, failed: 0, skipped: 0 };
    },
    environment: () => "production",
    log: () => {},
  });
  const results = await Promise.all([handler(dispatch()), handler(dispatch())]);
  assert.deepEqual(
    results.map((result) => result.status),
    [200, 200],
  );
  assert.equal(runs, 1);
  assert.equal((await handler(dispatch())).status, 200);
  assert.equal(runs, 1);
  assert.equal((await handler(dispatch("schx_next"))).status, 200);
  assert.equal(runs, 2);
});

test("failed scheduled imports surface as failures and the next regular occurrence can retry", async () => {
  const receipts = new Set<string>();
  let runs = 0;
  const handler = createCalendarScheduleHandler({
    claim: async (metadata) => {
      if (receipts.has(metadata.executionId)) return false;
      receipts.add(metadata.executionId);
      return true;
    },
    run: async () => {
      runs++;
      return { synced: 1, failed: 1, skipped: 0 };
    },
    environment: () => "production",
    log: () => {},
  });
  await assert.rejects(handler(dispatch()), /failed for 1 connection/);
  assert.equal((await handler(dispatch())).status, 200);
  assert.equal(runs, 1);
  await assert.rejects(
    handler(dispatch("schx_next")),
    /failed for 1 connection/,
  );
  assert.equal(runs, 2);
});

test("the external refresh endpoint still requires a configured 32-character bearer secret", () => {
  const secret = "s".repeat(32);
  const request = (value?: string) =>
    new Request("https://cohost.example/api/cron/sync", {
      headers: value ? { authorization: value } : {},
    });
  for (const configured of ["", "short"]) {
    assert.throws(
      () => assertCronAuthorization(request(), configured),
      (error: unknown) => error instanceof HttpError && error.status === 503,
    );
  }
  for (const value of [
    undefined,
    `Bearer ${"x".repeat(32)}`,
    `Bearer ${secret}extra`,
    secret,
  ]) {
    assert.throws(
      () => assertCronAuthorization(request(value), secret),
      (error: unknown) => error instanceof HttpError && error.status === 401,
    );
  }
  assert.doesNotThrow(() =>
    assertCronAuthorization(request(`Bearer ${secret}`), secret),
  );
});

test("scheduled and external refreshes share enabled-feed selection and safe result counts", async () => {
  const db = new DatabaseClient(async (sql, values) => {
    assert.match(sql, /"feeds"/);
    assert.match(sql, /"last_attempt_at" ASC NULLS FIRST/);
    assert.match(sql, /LIMIT/);
    assert.deepEqual(values, [true, 100]);
    return {
      rows: [{ id: "listing-1" }, { id: "listing-2" }, { id: "listing-3" }],
    };
  });
  const summary = await runCalendarSync(db, async (_db, feeds) => {
    assert.equal(feeds.length, 3);
    return [
      { id: "listing-1", ok: true, events: 2 },
      { id: "listing-2", ok: true, skipped: true, message: "Lease busy" },
      { id: "listing-3", ok: false, error: "Failed" },
    ];
  });
  assert.deepEqual(summary, { synced: 1, failed: 1, skipped: 1 });
  let attempted = false;
  const broken = new DatabaseClient(async () => {
    throw new Error("private database details");
  });
  await assert.rejects(
    runCalendarSync(broken, async () => {
      attempted = true;
      return [];
    }),
    (error: unknown) =>
      error instanceof HttpError &&
      error.message === "Calendars could not be loaded",
  );
  assert.equal(attempted, false);
});
