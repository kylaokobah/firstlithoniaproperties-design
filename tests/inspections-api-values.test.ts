import test from "node:test";
import assert from "node:assert/strict";
import { HttpError } from "../lib/server/http";
import {
  checklistValues,
  inspectionValues,
  inspectorValues,
  responseValues,
  reviewValues,
  uploadValues,
  verifyInspectionBytes,
  MAX_INSPECTION_FILE_SIZE,
} from "../lib/server/inspection-values";

const property = "10000000-0000-4000-8000-000000000001",
  inspector = "10000000-0000-4000-8000-000000000002";
const checklist = [
  {
    id: "locks",
    label: "Check the entry lock",
    section: "Entry",
    required: true,
  },
  {
    id: "patio",
    label: "Check the patio",
    section: "Outside",
    required: false,
  },
];
const base = {
  property_id: property,
  unit_id: null,
  cleaning_visit_id: null,
  inspector_id: inspector,
  scheduled_date: "2026-11-20",
  start_time: "15:00",
  end_time: "15:30",
  instructions: "Check after cleaning",
  checklist,
};
const invalid = (fn: () => unknown, status = 400) =>
  assert.throws(
    fn,
    (e: unknown) => e instanceof HttpError && e.status === status,
  );

test("server checklist validation rejects duplicate IDs and forged requirement types", () => {
  assert.deepEqual(checklistValues(checklist), checklist);
  invalid(() => checklistValues([...checklist, checklist[0]]));
  invalid(() => checklistValues([{ ...checklist[0], required: "false" }]));
  invalid(() => checklistValues([{ ...checklist[0], id: "../locks" }]));
  invalid(() => checklistValues([{ ...checklist[0], label: "   " }]));
  invalid(() => checklistValues([{ ...checklist[0], owner_id: property }]));
});
test("draft responses permit omissions while submit requires each required item", () => {
  assert.deepEqual(responseValues([], checklist), []);
  invalid(() => responseValues([], checklist, true));
  assert.equal(
    responseValues(
      [{ item_id: "locks", result: "pass", notes: "" }],
      checklist,
      true,
    ).length,
    1,
  );
});
test("server rejects invented, duplicated and unannotated issue or N/A responses", () => {
  for (const responses of [
    [{ item_id: "unknown", result: "pass", notes: "" }],
    [{ item_id: "locks", result: "issue", notes: "  " }],
    [{ item_id: "locks", result: "not_applicable", notes: "" }],
    [{ item_id: "locks", result: "approved", notes: "" }],
    [
      { item_id: "locks", result: "pass", notes: "" },
      { item_id: "locks", result: "pass", notes: "" },
    ],
    [{ item_id: "locks", result: "pass", notes: "", status: "approved" }],
  ])
    invalid(() => responseValues(responses, checklist, true));
  assert.equal(
    responseValues(
      [
        {
          item_id: "locks",
          result: "not_applicable",
          notes: "This room uses a keyed deadbolt.",
        },
      ],
      checklist,
      true,
    )[0].result,
    "not_applicable",
  );
});
test("owner schedule fields reject client role, completed status and property reassignment", () => {
  assert.equal(inspectionValues(base).scheduled_date, "2026-11-20");
  invalid(() => inspectionValues({ ...base, workspace_id: property }));
  invalid(() => inspectionValues({ ...base, status: "approved" }));
  invalid(() => inspectionValues({ ...base, property_id: inspector }, base));
  invalid(() => inspectionValues({ ...base, unit_id: inspector }, base));
  invalid(() => inspectionValues({ ...base, end_time: "14:59" }));
  invalid(() => inspectionValues({ ...base, scheduled_date: "2026-02-30" }));
});
test("answered checklist labels and submitted snapshots stay frozen across schedule changes", () => {
  const existing = {
    ...base,
    responses: [{ item_id: "locks", result: "pass", notes: "" }],
    submitted_at: null,
  };
  invalid(
    () =>
      inspectionValues(
        {
          checklist: [
            { ...checklist[0], label: "A different question" },
            checklist[1],
          ],
        },
        existing,
      ),
    409,
  );
  const submitted = {
    ...base,
    responses: [],
    submitted_at: "2026-11-20T20:00:00Z",
  };
  invalid(
    () => inspectionValues({ checklist: checklist.slice(0, 1) }, submitted),
    409,
  );
  const reorderedKeys = checklist.map((item) => ({
    required: item.required,
    section: item.section,
    label: item.label,
    id: item.id,
  }));
  assert.equal(
    inspectionValues(
      { checklist: reorderedKeys, start_time: "16:00", end_time: "16:30" },
      submitted,
    ).start_time,
    "16:00",
  );
});
test("inspector allowlist and owner review accept only the intended fields and decisions", () => {
  assert.deepEqual(
    inspectorValues({ name: " Inspector ", email: " Inspector@Example.COM " }),
    { name: "Inspector", email: "inspector@example.com" },
  );
  invalid(() => inspectorValues({ name: "Person", email: "invalid" }));
  invalid(() =>
    inspectorValues({
      name: "Person",
      email: "person@example.com",
      user_id: property,
    }),
  );
  invalid(() => reviewValues({ decision: "needs_revisit", review_notes: "" }));
  invalid(() => reviewValues({ decision: "scheduled", review_notes: "Later" }));
  assert.equal(
    reviewValues({
      decision: "needs_revisit",
      review_notes: "Please check the lock again.",
    }).decision,
    "needs_revisit",
  );
});
test("upload metadata is bounded, path-free and limited to matching PDF or image extensions", () => {
  assert.equal(
    uploadValues({
      name: "Checklist.PDF",
      mime_type: "application/pdf",
      size: MAX_INSPECTION_FILE_SIZE,
    }).size,
    MAX_INSPECTION_FILE_SIZE,
  );
  for (const input of [
    { name: "../checklist.pdf", mime_type: "application/pdf", size: 20 },
    { name: "checklist.pdf", mime_type: "text/html", size: 20 },
    { name: "checklist.html", mime_type: "application/pdf", size: 20 },
    { name: "checklist.pdf", mime_type: "application/pdf", size: 0 },
    {
      name: "checklist.pdf",
      mime_type: "application/pdf",
      size: MAX_INSPECTION_FILE_SIZE + 1,
    },
    { name: "checklist.pdf", mime_type: "application/pdf", size: 1.5 },
    {
      name: "checklist.pdf",
      mime_type: "application/pdf",
      size: 20,
      object_path: "another-workspace/secret",
    },
  ])
    invalid(() => uploadValues(input));
});
test("stored bytes must match the registered size and MIME signature", () => {
  const samples: [string, number[]][] = [
    ["application/pdf", [37, 80, 68, 70, 45, 49]],
    ["image/jpeg", [255, 216, 255, 224]],
    ["image/png", [137, 80, 78, 71, 13, 10, 26, 10]],
    ["image/webp", [82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80]],
  ];
  for (const [mime, bytes] of samples) {
    assert.doesNotThrow(() =>
      verifyInspectionBytes(Uint8Array.from(bytes), mime, bytes.length),
    );
    invalid(() =>
      verifyInspectionBytes(Uint8Array.from(bytes), mime, bytes.length + 1),
    );
    invalid(() =>
      verifyInspectionBytes(
        Uint8Array.from([60, 104, 116, 109, 108, 62]),
        mime,
        6,
      ),
    );
  }
  invalid(() => verifyInspectionBytes(new Uint8Array(), "application/pdf", 0));
});
