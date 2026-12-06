export type ListingPlatform = "airbnb" | "vrbo";
export type ListingLink = {
  id: string;
  property_id: string;
  unit_id: string | null;
  platform: ListingPlatform;
  url: string;
  label: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};
