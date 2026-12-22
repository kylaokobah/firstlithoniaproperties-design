export type Channel = "direct" | "airbnb" | "vrbo" | "owner";
export type Property = {
  id: string;
  name: string;
  location: string;
  bedrooms: number;
  bathrooms: number;
  shared: boolean;
  color: string;
};
export type Unit = { id: string; property_id: string; name: string };
export type Reservation = {
  id: string;
  property_id: string;
  unit_id: string | null;
  guest_name: string;
  check_in: string;
  check_out: string;
  channel: Channel;
  status: "confirmed" | "cancelled";
  notes: string;
  feed_id?: string | null;
};
export type Contact = {
  id: string;
  name: string;
  company: string;
  category: string;
  phone: string;
  email: string;
  property_id: string | null;
  availability: string;
  rate: string;
  notes: string;
};
export type Feed = {
  id: string;
  property_id: string;
  unit_id: string | null;
  channel: "airbnb" | "vrbo";
  label: string;
  last_success_at: string | null;
  last_attempt_at: string | null;
  error: string | null;
  export_token: string;
  enabled: boolean;
  archived_at?: string | null;
  needs_reconnect?: boolean;
};
export type Issue = {
  id: string;
  property_id: string;
  reservation_id: string;
  other_reservation_id: string;
  message: string;
  created_at: string;
};
export type State = {
  properties: Property[];
  units: Unit[];
  reservations: Reservation[];
  contacts: Contact[];
  feeds: Feed[];
  issues: Issue[];
};
