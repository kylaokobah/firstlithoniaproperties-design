import test from "node:test";
import assert from "node:assert/strict";
import { APICallError, NoOutputGeneratedError, RetryError } from "ai";
import { communicationGenerationError } from "../lib/communication-ai-errors";
import { HttpError } from "../lib/server/http";

const privateText = "PRIVATE-API-KEY-AND-GUEST-CASE";
function providerError(statusCode?: number, message = privateText) {
  return new APICallError({ message, url: "https://api.anthropic.com/v1/messages", requestBodyValues: { prompt: privateText }, statusCode, responseHeaders: { "x-private": privateText }, responseBody: privateText });
}
test("provider failures give actionable fixed messages without leaking request or response data", () => {
  for (const [status, expected] of [[401,/API key/],[403,/model access/],[404,/ANTHROPIC_MODEL/],[429,/rate limited/],[500,/temporarily unavailable/],[529,/temporarily unavailable/],[400,/rejected the drafting request/]] as const) {
    const safe = communicationGenerationError(providerError(status));
    assert.ok(safe instanceof HttpError);assert.match(safe.message,expected);assert.ok(!safe.message.includes(privateText));assert.ok(safe.status >= 500);
  }
  assert.match(communicationGenerationError(providerError()).message,/could not be reached/);
});
test("billing errors and exhausted retries retain their safe recovery guidance", () => {
  const billing=providerError(400,`Your credit balance is too low. ${privateText}`);
  const safe=communicationGenerationError(billing);
  assert.equal(safe.status,503);assert.match(safe.message,/Claude API billing/);assert.ok(!safe.message.includes(privateText));
  const retry=new RetryError({message:privateText,reason:"maxRetriesExceeded",errors:[providerError(500),providerError(429)]});
  assert.match(communicationGenerationError(retry).message,/rate limited/);assert.ok(!communicationGenerationError(retry).message.includes(privateText));
});
test("timeouts, incomplete output and unknown failures never return provider text", () => {
  const timeout=new Error(privateText);timeout.name="TimeoutError";
  assert.equal(communicationGenerationError(timeout).status,504);
  const incomplete=communicationGenerationError(new NoOutputGeneratedError({message:privateText,cause:new Error(privateText)}));
  assert.match(incomplete.message,/incomplete draft/);assert.ok(!incomplete.message.includes(privateText));
  assert.match(communicationGenerationError(new Error(privateText)).message,/could not complete/);
  assert.ok(!communicationGenerationError({message:privateText,responseBody:privateText}).message.includes(privateText));
});
