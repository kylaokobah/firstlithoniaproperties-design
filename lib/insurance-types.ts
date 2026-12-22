import type { PortfolioProperty } from "./portfolio-types";
export type InsuranceStatus = "unknown" | "active" | "pending_renewal" | "canceled" | "nonrenewed" | "lapsed" | "replaced";
export type InsurancePolicyValues = {
 property_id:string; title:string; carrier:string; policy_number:string; status:InsuranceStatus;
 effective_date:string|null; expiration_date:string|null; renewal_date:string|null; cancellation_date:string|null;
 previous_annual_premium:number|null; annual_premium:number|null;
 assignee:string; evidence_reference:string; document_url:string; notes:string;
};
export type InsurancePolicy = InsurancePolicyValues & {
 id:string; review_required:boolean; last_reviewed_on:string|null; created_at:string; updated_at:string;
};
export type InsuranceReview = {
 id:string; policy_id:string; property_id:string; reviewed_on:string; reviewed_by:string;
 effective_date:string; expiration_date:string; renewal_date:string;
 previous_annual_premium:number; annual_premium:number; increase_amount:number; increase_percent:number|null;
 evidence_reference:string; notes:string; snapshot:InsurancePolicyValues;
 owner_acknowledged_at:string|null; owner_acknowledged_by:string|null; created_at:string;
};
export type InsuranceData = {policies:InsurancePolicy[]; reviews:InsuranceReview[]; properties:PortfolioProperty[]; today:string};
export type InsuranceAttention = {severity:"urgent"|"warning"|"info"|"ok"; label:string; messages:string[]; days_to_renewal:number|null; increase_amount:number|null; increase_percent:number|null; unacknowledged_increases:number};
export type InsuranceReviewValues = {expected_updated_at:string; reviewed_on:string; reviewed_by:string; coverage_verified:boolean; dates_verified:boolean; premium_verified:boolean; evidence_reference:string; notes:string};
