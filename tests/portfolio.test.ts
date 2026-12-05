import test from "node:test";
import assert from "node:assert/strict";
import { dueStatus, knownTotal, nextDueDate } from "../lib/portfolio";
import { createPortfolioDemo } from "../lib/portfolio-demo";
import { demoState } from "../lib/demo";

test("completed, cancelled and inapplicable records never become overdue", () => {
  for (const status of ["completed", "cancelled", "not_applicable"] as const)
    assert.equal(
      dueStatus({ status, due_date: "2024-01-01" }, "2026-11-19"),
      status,
    );
});
test("due states distinguish no date, overdue, today and the 30-day boundary", () => {
  const check = (due_date: string | null) =>
    dueStatus({ status: "open", due_date }, "2026-11-19");
  assert.equal(check(null), "no_date");
  assert.equal(check("2026-11-18"), "overdue");
  assert.equal(check("2026-11-19"), "due_today");
  assert.equal(check("2026-12-19"), "due_soon");
  assert.equal(check("2026-12-20"), "upcoming");
});
test("renewal date proposals clamp month ends and leap years without overflow", () => {
  assert.equal(nextDueDate("2024-02-29", "annual"), "2025-02-28");
  assert.equal(nextDueDate("2026-01-31", "monthly"), "2026-02-28");
  assert.equal(nextDueDate("2026-11-30", "quarterly"), "2027-02-28");
  assert.equal(nextDueDate("2026-11-19", "none"), null);
  assert.equal(nextDueDate("2026-02-30", "annual"), null);
});
test("unknown amounts remain unknown while an entered zero is included", () => {
  assert.deepEqual(knownTotal([null, 0, 10.2, 0.1]), {
    total: 10.3,
    known: 3,
    missing: 1,
  });
  assert.deepEqual(knownTotal([null]), { total: 0, known: 0, missing: 1 });
});
test("portfolio includes furnished assets without changing their booking inventory", () => {
  const furnished = demoState();
  const portfolio = createPortfolioDemo(furnished.properties);
  assert.equal(furnished.properties.length, 2);
  assert.equal(
    portfolio.properties.filter((p) => p.rental_type === "furnished").length,
    2,
  );
  assert.equal(
    portfolio.properties.filter((p) => p.rental_type === "unfurnished").length,
    2,
  );
  assert.ok(portfolio.services.some((s) => s.cost === null));
  assert.ok(portfolio.obligations.every((o) => o.notes.includes("sample")));
});
