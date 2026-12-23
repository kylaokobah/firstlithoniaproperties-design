import test from "node:test";
import assert from "node:assert/strict";
import { checkoutPlatformPending, checkoutTimeLabel } from "../lib/reservation-display";

test("checkout labels preserve property wall-clock time regardless of browser timezone", () => {
  assert.equal(checkoutTimeLabel("14:00"), "2:00 PM");
  assert.equal(checkoutTimeLabel("12:30:00"), "12:30 PM");
  assert.equal(checkoutTimeLabel("09:05"), "9:05 AM");
  for (const value of [null, undefined, "", "24:00", "14:99", "2027-01-01T14:00Z"]) assert.equal(checkoutTimeLabel(value), null);
});

test("external checkout confirmation is pending only for a recorded channel late checkout", () => {
  assert.equal(checkoutPlatformPending({ channel: "airbnb", late_checkout_time: "13:30", platform_checkout_updated: false }), true);
  assert.equal(checkoutPlatformPending({ channel: "vrbo", late_checkout_time: "14:00", platform_checkout_updated: true }), false);
  assert.equal(checkoutPlatformPending({ channel: "direct", late_checkout_time: "13:00", platform_checkout_updated: false }), false);
  assert.equal(checkoutPlatformPending({ channel: "airbnb", late_checkout_time: null, platform_checkout_updated: false }), false);
});
