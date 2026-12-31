import test from "node:test";
import assert from "node:assert/strict";
import { clarificationContext, completeGuestDraft, guestClarificationAnswers, guestContextWithAnswers } from "../lib/server/guest-drafting";
import { HttpError } from "../lib/server/http";
import type { CommunicationDraft } from "../lib/communications-types";

const reply: CommunicationDraft = { subject: "", body: "Yes, 11 AM works. The early check-in fee is $10.", checks: [], questions: [], recommended_action: "" };

test("an essential missing fact asks the operator before the writer or history is called", async () => {
  const calls: string[] = [];
  const result = await completeGuestDraft({
    check: async () => { calls.push("preflight"); return ["What time does the guest want to arrive?"]; },
    write: async () => { calls.push("write"); return reply; },
    save: async () => { calls.push("save"); return { id: "saved" }; },
  });
  assert.deepEqual(calls, ["preflight"]);
  assert.deepEqual(result, { status: "needs_clarification", questions: ["What time does the guest want to arrive?"] });
  assert.equal("draft" in result, false); assert.equal("guest_draft" in result, false);
});

test("answered facts allow writing and saving once, in that order", async () => {
  const calls: string[] = [];
  const result = await completeGuestDraft({
    check: async () => { calls.push("preflight"); return []; },
    write: async () => { calls.push("write"); return reply; },
    save: async draft => { calls.push("save"); assert.equal(draft, reply); return { id: "saved", body: draft.body }; },
  });
  assert.deepEqual(calls, ["preflight", "write", "save"]);
  assert.deepEqual(result, { status: "ready", draft: reply, guest_draft: { id: "saved", body: reply.body } });
});

test("a newly discovered blocker discards final output and never saves a partial draft", async () => {
  let saves = 0;
  const result = await completeGuestDraft({
    check: async () => [],
    write: async () => ({ ...reply, questions: ["Has the owner approved this refund?"] }),
    save: async () => { saves++; return { id: "unsafe" }; },
  });
  assert.equal(saves, 0);
  assert.deepEqual(result, { status: "needs_clarification", questions: ["Has the owner approved this refund?"] });
  assert.equal("draft" in result, false);
});

test("a failed preflight cannot fall through to writing or saving", async () => {
  let called = false;
  await assert.rejects(completeGuestDraft({
    check: async () => { throw new HttpError(504, "Timed out"); },
    write: async () => { called = true; return reply; },
    save: async () => { called = true; return {}; },
  }), (error: HttpError) => error.status === 504);
  assert.equal(called, false);
});

test("clarification answers are bounded, nonblank, unique and preserve verified operator facts", () => {
  const answers = guestClarificationAnswers([{ question: " Requested arrival? ", answer: " 11:30 AM; owner approved and room confirmed ready. " }]);
  assert.deepEqual(answers, [{ question: "Requested arrival?", answer: "11:30 AM; owner approved and room confirmed ready." }]);
  assert.equal(clarificationContext(answers), "Question: Requested arrival?\nAnswer: 11:30 AM; owner approved and room confirmed ready.");
  assert.deepEqual(guestClarificationAnswers(undefined), []);
  for (const value of [null, {}, [{ question: "", answer: "yes" }], [{ question: "Ready?", answer: " " }], [{ question: "Ready?", answer: "yes", approval: true }], [{ question: "Ready?", answer: "a" }, { question: "Ready?", answer: "b" }], Array.from({ length: 13 }, (_, i) => ({ question: `Question ${i}`, answer: "answer" })), [{ question: "x".repeat(601), answer: "yes" }], [{ question: "Ready?", answer: "x".repeat(1501) }], Array.from({ length: 4 }, (_, i) => ({ question: `Question ${i}`, answer: "x".repeat(1000) }))]) assert.throws(() => guestClarificationAnswers(value), HttpError);
});

test("saved context retains answered facts on reopen and rejects combined overflow before generation", () => {
  const answers = [{ question: "Arrival?", answer: "11 AM; readiness confirmed and owner approved." }];
  const saved = guestContextWithAnswers("Verified case context", answers);
  assert.match(saved, /Verified case context\n\nOperator clarification answers:/);
  assert.match(saved, /Question: Arrival\?\nAnswer: 11 AM; readiness confirmed and owner approved\./);
  assert.equal(guestContextWithAnswers(saved, []), saved);
  assert.equal(guestContextWithAnswers("x".repeat(8000), []).length, 8000);
  assert.throws(() => guestContextWithAnswers("x".repeat(8000), answers), HttpError);
});
