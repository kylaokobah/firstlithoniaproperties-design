export type Inspector = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  user_id?: string | null;
  created_at?: string;
};
export type InspectionItem = {
  id: string;
  section: string;
  label: string;
  required: boolean;
};
export type InspectionResponse = {
  item_id: string;
  result: "pass" | "issue" | "not_applicable";
  notes: string;
};
export type InspectionStatus =
  | "scheduled"
  | "in_progress"
  | "submitted"
  | "approved"
  | "needs_revisit"
  | "cancelled";
export type Inspection = {
  id: string;
  property_id: string;
  unit_id: string | null;
  cleaning_visit_id: string | null;
  inspector_id: string;
  property_name: string;
  property_location: string;
  unit_name: string;
  inspector_name: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  status: InspectionStatus;
  instructions: string;
  checklist: InspectionItem[];
  responses: InspectionResponse[];
  inspector_notes: string;
  submitted_at: string | null;
  review_notes: string;
  reviewed_at: string | null;
  cleaning_status: string | null;
  cleaning_completed_date: string | null;
  created_at?: string;
  updated_at?: string;
};
export type InspectionFile = {
  id: string;
  inspection_id: string;
  name: string;
  mime_type: string;
  size: number;
  status: "pending" | "uploaded";
  created_at: string;
  uploaded_by?: string;
  uploaded_at?: string | null;
};
export type InspectionSubmission = {
  id: string;
  inspection_id: string;
  responses: InspectionResponse[];
  checklist?: InspectionItem[];
  inspector_notes: string;
  file_ids: string[];
  submitted_at: string;
  version?: number;
};
export type InspectionData = {
  inspectors: Inspector[];
  inspections: Inspection[];
  files: InspectionFile[];
  submissions: InspectionSubmission[];
};
