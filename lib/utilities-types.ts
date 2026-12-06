import type { PortfolioProperty } from "./portfolio-types";

export type UtilityCategory =
  | "electricity"
  | "gas"
  | "water_sewer"
  | "internet"
  | "trash"
  | "security"
  | "lawn"
  | "pest"
  | "mosquito"
  | "hoa"
  | "assessment"
  | "property_tax"
  | "insurance"
  | "license"
  | "inspection"
  | "repairs"
  | "fees"
  | "other";
export type BillingFrequency = "monthly" | "every_two_months" | "quarterly" | "annual" | "one_off";
export type UtilityAccount = {
  id: string;
  property_id: string;
  provider: string;
  name: string;
  category: UtilityCategory;
  billing_frequency: BillingFrequency;
  invoice_month: number | null;
  invoice_day: number | null;
  payment_due_day: number | null;
  schedule_start_month: string | null;
  active: boolean;
  notes: string;
  source_label: string | null;
  created_at: string;
  updated_at: string;
};
export type UtilityPaymentStatus = "unknown" | "unpaid" | "paid";
export type UtilityInvoice = {
  id: string;
  account_id: string;
  property_id: string;
  billing_month: string;
  amount: number | null;
  invoice_received_date: string | null;
  due_date: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  payment_status: UtilityPaymentStatus;
  paid_date: string | null;
  notes: string;
  source_label: string | null;
  source_sheet: string | null;
  source_cell: string | null;
  created_at: string;
  updated_at: string;
};
export type UtilitiesData = {
  properties: PortfolioProperty[];
  accounts: UtilityAccount[];
  invoices: UtilityInvoice[];
};
