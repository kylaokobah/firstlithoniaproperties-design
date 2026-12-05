import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultChecklist,
  checklistSubmissionError,
  checklistProgress,
  inspectionFileError,
} from "../lib/inspections";
import { createInspectionsDemo } from "../lib/inspections-demo";
import { demoState } from "../lib/demo";
import type {
  InspectionResponse,
  InspectionFile,
} from "../lib/inspection-types";
const furnished = demoState(),
  job = createInspectionsDemo(furnished.properties, furnished.units, [])
    .inspections[0];
const responses: InspectionResponse[] = job.checklist.map((item) => ({
  item_id: item.id,
  result: "pass",
  notes: "",
}));
const file: InspectionFile = {
  id: "file-1",
  inspection_id: job.id,
  name: "checklist.pdf",
  mime_type: "application/pdf",
  size: 100,
  status: "uploaded",
  created_at: "2026-11-20T12:00:00Z",
};
test("required checklist responses and a completed file upload are both required", () => {
  assert.match(
    checklistSubmissionError(job, [], [file]) || "",
    /every required/,
  );
  assert.match(checklistSubmissionError(job, responses, []) || "", /Upload/);
  assert.match(
    checklistSubmissionError(job, responses, [
      { ...file, status: "pending" },
    ]) || "",
    /Upload/,
  );
  assert.equal(checklistSubmissionError(job, responses, [file]), null);
});
test("issue and N/A results require notes, and unrelated/duplicate responses are rejected", () => {
  assert.match(
    checklistSubmissionError(
      job,
      [{ ...responses[0], result: "issue" }, ...responses.slice(1)],
      [file],
    ) || "",
    /Add a note/,
  );
  assert.match(
    checklistSubmissionError(
      job,
      [{ ...responses[0], result: "not_applicable" }, ...responses.slice(1)],
      [file],
    ) || "",
    /Add a note/,
  );
  assert.match(
    checklistSubmissionError(job, [...responses, responses[0]], [file]) || "",
    /do not match/,
  );
  assert.equal(
    checklistProgress(job.checklist, responses).completed,
    job.checklist.length,
  );
});
test("post-cleaning submission is blocked while the linked cleaner is unfinished", () => {
  const linked = {
    ...job,
    cleaning_visit_id: "cleaning-1",
    cleaning_status: "scheduled",
  };
  assert.match(
    checklistSubmissionError(linked, responses, [file]) || "",
    /cleaning must be completed/,
  );
  assert.equal(
    checklistSubmissionError(
      { ...linked, cleaning_status: "completed" },
      responses,
      [file],
    ),
    null,
  );
});
test("submitted or approved jobs cannot be submitted again without reopening", () => {
  for (const status of ["submitted", "approved", "cancelled"] as const)
    assert.match(
      checklistSubmissionError({ ...job, status }, responses, [file]) || "",
      /not open/,
    );
});
test("revisits require new evidence created and finalized after the previous submission", () => {
  const revisit = {
    ...job,
    status: "needs_revisit" as const,
    submitted_at: "2026-11-20T13:00:00Z",
  };
  for (const old of [
    file,
    { ...file, uploaded_at: "2026-11-20T14:00:00Z" },
    { ...file, created_at: "2026-11-20T14:00:00Z" },
  ])
    assert.match(
      checklistSubmissionError(revisit, responses, [old]) || "",
      /Upload a new/,
    );
  assert.equal(
    checklistSubmissionError(revisit, responses, [
      {
        ...file,
        created_at: "2026-11-20T14:00:00Z",
        uploaded_at: "2026-11-20T14:01:00Z",
      },
    ]),
    null,
  );
});
test("uploaded checklist file validation checks type, extension and bounded content size", () => {
  assert.equal(
    inspectionFileError({
      name: "Checklist.pdf",
      type: "application/pdf",
      size: 1024,
    }),
    null,
  );
  for (const invalid of [
    { name: "a.exe", type: "application/pdf", size: 20 },
    { name: "a.pdf", type: "application/pdf", size: 0 },
    { name: "a.pdf", type: "application/pdf", size: 11 * 1024 * 1024 },
    { name: "a.html", type: "text/html", size: 20 },
  ])
    assert.ok(inspectionFileError(invalid));
});
test("default checklist copies can be edited per assignment without altering the template", () => {
  const first = defaultChecklist();
  first[0].label = "Changed";
  assert.notEqual(defaultChecklist()[0].label, "Changed");
});
