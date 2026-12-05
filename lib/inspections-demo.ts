import { addDays, iso } from "./dates";
import { defaultChecklist } from "./inspections";
import type { Property, Unit } from "./types";
import type { CleaningVisit } from "./operations-types";
import type { InspectionData, Inspection } from "./inspection-types";
export function createInspectionsDemo(
  properties: Property[],
  units: Unit[],
  cleanings: CleaningVisit[],
): InspectionData {
  const today = iso(new Date()),
    inspector = {
      id: "sample-inspector",
      name: "Sample Inspector",
      email: "inspector@example.com",
      active: true,
      user_id: null,
    };
  const property = properties[0];
  if (!property)
    return {
      inspectors: [inspector],
      inspections: [],
      files: [],
      submissions: [],
    };
  const cleaning = cleanings.find(
    (v) => v.property_id === property.id && v.status !== "cancelled",
  );
  const cleanDay = cleaning?.service_date || addDays(today, 1);
  const day = cleanDay < today ? today : cleanDay;
  const job: Inspection = {
    id: "sample-inspection-1",
    property_id: property.id,
    unit_id: cleaning?.unit_id || null,
    cleaning_visit_id: cleaning?.id || null,
    inspector_id: inspector.id,
    property_name: property.name,
    property_location: property.location,
    unit_name:
      units.find((u) => u.id === cleaning?.unit_id)?.name || "Whole property",
    inspector_name: inspector.name,
    scheduled_date: day,
    start_time: "15:00",
    end_time: "16:00",
    status: "scheduled",
    instructions:
      "Sample post-cleaning inspection. Check the space after the cleaner has finished. Record any issues and upload the completed checklist.",
    checklist: defaultChecklist(),
    responses: [],
    inspector_notes: "",
    submitted_at: null,
    review_notes: "",
    reviewed_at: null,
    cleaning_status: cleaning?.status || null,
    cleaning_completed_date: cleaning?.completed_date || null,
  };
  return {
    inspectors: [inspector],
    inspections: [job],
    files: [],
    submissions: [],
  };
}
