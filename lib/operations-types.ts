export type LaundryStatus =
  | "at_property"
  | "ready_for_pickup"
  | "picked_up"
  | "at_laundry"
  | "out_for_delivery"
  | "returned"
  | "cancelled";
export type LaundryLoad = {
  id: string;
  property_id: string;
  unit_id: string | null;
  provider: string;
  bag_label: string;
  bag_count: number | null;
  contents: string;
  status: LaundryStatus;
  current_location: string;
  pickup_date: string | null;
  pickup_time: string;
  return_date: string | null;
  return_time: string;
  actual_pickup_date: string | null;
  actual_return_date: string | null;
  booking_reference: string;
  cost: number | null;
  notes: string;
};
export type CleaningStatus =
  "scheduled" | "confirmed" | "in_progress" | "completed" | "cancelled";
export type CleaningVisit = {
  id: string;
  property_id: string;
  unit_id: string | null;
  cleaner_contact_id: string | null;
  cleaner_name: string;
  service_date: string;
  start_time: string;
  end_time: string;
  status: CleaningStatus;
  cleaning_type: "turnover" | "deep_clean" | "routine" | "inspection";
  related_reservation_id: string | null;
  completed_date: string | null;
  cost: number | null;
  notes: string;
};
export type OperationsData = {
  laundry: LaundryLoad[];
  cleanings: CleaningVisit[];
};
