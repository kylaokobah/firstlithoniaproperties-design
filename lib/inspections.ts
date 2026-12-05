import type {
  Inspection,
  InspectionItem,
  InspectionResponse,
  InspectionFile,
} from "./inspection-types";
export const MAX_INSPECTION_FILE_BYTES = 10 * 1024 * 1024;
export const INSPECTION_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
const labels = [
  ["Entry", "Entry, locks, and access equipment are working"],
  ["Living areas", "Floors, surfaces, and furniture are clean"],
  ["Bedrooms", "Beds are made with clean, undamaged linens"],
  ["Bedrooms", "Drawers and closets are free of left-behind items"],
  ["Bathrooms", "Toilet, shower, sink, and mirror are clean"],
  ["Bathrooms", "Fresh towels, soap, and toilet paper are stocked"],
  ["Kitchen", "Dishes, counters, sink, and appliances are clean"],
  ["Kitchen", "Fridge and pantry are free of expired or leftover food"],
  ["Laundry", "Fresh linens and towels are available for the next stay"],
  ["Whole space", "Trash and recycling have been removed"],
  ["Condition", "Visible damage or maintenance issues are recorded"],
  [
    "Final check",
    "Lights, climate controls, and readiness details are checked",
  ],
] as const;
export function defaultChecklist(): InspectionItem[] {
  return labels.map(([section, label], index) => ({
    id: `inspection-check-${index + 1}`,
    section,
    label,
    required: true,
  }));
}
export const DEFAULT_INSPECTION_CHECKLIST = defaultChecklist();
export function checklistProgress(
  items: InspectionItem[],
  responses: InspectionResponse[],
) {
  const required = items.filter((i) => i.required);
  const completed = required.filter((item) =>
    responses.some(
      (r) =>
        r.item_id === item.id &&
        ["pass", "issue", "not_applicable"].includes(r.result) &&
        (r.result === "pass" || r.notes.trim()),
    ),
  ).length;
  return {
    completed,
    total: required.length,
    issues: responses.filter(
      (r) => items.some((i) => i.id === r.item_id) && r.result === "issue",
    ).length,
  };
}
export function checklistSubmissionError(
  job: Inspection,
  responses: InspectionResponse[],
  files: InspectionFile[],
): string | null {
  if (!["scheduled", "in_progress", "needs_revisit"].includes(job.status))
    return "This inspection is not open for submission.";
  if (job.cleaning_visit_id && job.cleaning_status !== "completed")
    return "The linked cleaning must be completed before the post-cleaning inspection is submitted.";
  const seen = new Set<string>();
  for (const response of responses) {
    if (
      seen.has(response.item_id) ||
      !job.checklist.some((item) => item.id === response.item_id)
    )
      return "The checklist responses do not match this assignment.";
    seen.add(response.item_id);
    if (!["pass", "issue", "not_applicable"].includes(response.result))
      return "Choose a result for each checklist item.";
    if (response.result !== "pass" && !response.notes.trim())
      return "Add a note for each issue or not-applicable item.";
  }
  const progress = checklistProgress(job.checklist, responses);
  if (progress.completed !== progress.total)
    return "Complete every required checklist item before submitting.";
  if (
    !files.some(
      (file) =>
        file.inspection_id === job.id &&
        file.status === "uploaded" &&
        (!job.submitted_at ||
          (Date.parse(file.created_at) > Date.parse(job.submitted_at) &&
            Date.parse(file.uploaded_at || "") > Date.parse(job.submitted_at))),
    )
  )
    return job.submitted_at
      ? "Upload a new completed checklist PDF or photo for this revisit before submitting."
      : "Upload the completed checklist PDF or photo before submitting.";
  return null;
}
export function inspectionFileError(file: {
  name: string;
  type: string;
  size: number;
}): string | null {
  if (
    !INSPECTION_MIME_TYPES.includes(
      file.type as (typeof INSPECTION_MIME_TYPES)[number],
    )
  )
    return "Choose a PDF, JPEG, PNG, or WebP checklist file.";
  if (file.size <= 0 || file.size > MAX_INSPECTION_FILE_BYTES)
    return "Choose a nonempty file no larger than 10 MB.";
  const ext = file.name.toLowerCase().split(".").pop();
  const extensions: Record<string, string[]> = {
    "application/pdf": ["pdf"],
    "image/jpeg": ["jpg", "jpeg"],
    "image/png": ["png"],
    "image/webp": ["webp"],
  };
  if (!(extensions[file.type] || []).includes(ext || ""))
    return "The file extension must match the PDF or image type.";
  return null;
}
