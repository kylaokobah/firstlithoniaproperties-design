import type { Property } from "./types";

export type RentalType = "furnished" | "unfurnished" | "other";
export type PortfolioProperty = Property & {
  rental_type: RentalType;
  county: string;
  state: string;
  notes: string;
};
export type ServiceStatus =
  "open" | "scheduled" | "in_progress" | "completed" | "cancelled";
export type ServiceCategory =
  "maintenance" | "repair" | "inspection" | "cleaning" | "other";
export type ServiceRecord = {
  id: string;
  property_id: string;
  title: string;
  category: ServiceCategory;
  priority: "low" | "normal" | "urgent";
  status: ServiceStatus;
  requested_date: string;
  due_date: string | null;
  completed_date: string | null;
  vendor_contact_id: string | null;
  assignee: string;
  cost: number | null;
  notes: string;
};
export type ObligationKind =
  | "property_tax"
  | "county_license"
  | "state_license"
  | "insurance"
  | "inspection"
  | "other";
export type Recurrence = "none" | "monthly" | "quarterly" | "annual";
export type Obligation = {
  id: string;
  property_id: string;
  title: string;
  kind: ObligationKind;
  jurisdiction: string;
  reference_number: string;
  due_date: string;
  amount: number | null;
  recurrence: Recurrence;
  status: "open" | "completed" | "not_applicable";
  completed_date: string | null;
  notes: string;
  document_url: string;
  previous_id: string | null;
};
export type PortfolioData = {
  properties: PortfolioProperty[];
  services: ServiceRecord[];
  obligations: Obligation[];
};
