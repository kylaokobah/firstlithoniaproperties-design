import type { DatabaseClient } from "./postgres";
import { day,HttpError,text,uuid } from "./http";
import { money,portfolioRows } from "./portfolio";
import { insuranceToday } from "../insurance";
import type { InsuranceData,InsurancePolicyValues,InsuranceReviewValues } from "../insurance-types";
type Input=Record<string,unknown>;
const statuses=["unknown","active","pending_renewal","canceled","nonrenewed","lapsed","replaced"] as const;
export function insuranceOnly(input:Input,keys:readonly string[]){if(Object.keys(input).some(key=>!keys.includes(key)))throw new HttpError(400,"This insurance form contains an unsupported field.");}
function optionalDay(value:unknown){return value==null||value===""?null:day(value);}
function documentUrl(value:unknown){const raw=text(value??"","insurance document link",2000);if(!raw)return "";let u:URL;try{u=new URL(raw);}catch{throw new HttpError(400,"Use a full HTTPS document link.");}if(u.protocol!=="https:"||u.username||u.password)throw new HttpError(400,"Use a full HTTPS link without embedded credentials.");return u.toString();}
export function insuranceExpectedVersion(value:unknown):string{if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(Date.parse(value)))throw new HttpError(400,"Reload the policy before saving changes.");return value;}
export function insurancePolicyValues(input:Input,existing?:Input):InsurancePolicyValues{
 insuranceOnly(input,["property_id","title","carrier","policy_number","status","effective_date","expiration_date","renewal_date","cancellation_date","previous_annual_premium","annual_premium","assignee","evidence_reference","document_url","notes",...(existing?["expected_updated_at"]:[])]);
 const v={...existing,...input};if(existing&&v.property_id!==existing.property_id)throw new HttpError(400,"An insurance policy cannot be moved to another property.");
 if(!statuses.includes(v.status as typeof statuses[number]))throw new HttpError(400,"Choose a valid policy status.");
 const effective=optionalDay(v.effective_date),expiration=optionalDay(v.expiration_date),renewal=optionalDay(v.renewal_date),cancellation=optionalDay(v.cancellation_date);
 if(effective&&expiration&&expiration<=effective)throw new HttpError(400,"Policy expiration must be after its effective date.");
 if(expiration&&renewal&&renewal<expiration)throw new HttpError(400,"The renewal date must be on or after the policy expiration date.");
 if(cancellation&&effective&&cancellation<effective)throw new HttpError(400,"The cancellation date cannot predate the policy term.");
 return {property_id:uuid(v.property_id,"property"),title:text(v.title,"policy title",200,true),carrier:text(v.carrier??"","insurer",200),policy_number:text(v.policy_number??"","policy number",150),status:v.status as InsurancePolicyValues["status"],effective_date:effective,expiration_date:expiration,renewal_date:renewal,cancellation_date:cancellation,previous_annual_premium:money(v.previous_annual_premium,"previous annual premium"),annual_premium:money(v.annual_premium,"annual premium"),assignee:text(v.assignee??"","coordinator",150),evidence_reference:text(v.evidence_reference??"","verification reference",2000),document_url:documentUrl(v.document_url),notes:text(v.notes??"","policy notes",4000)};
}
export function insuranceReviewValues(input:Input,today=insuranceToday()):InsuranceReviewValues{
 insuranceOnly(input,["expected_updated_at","reviewed_on","reviewed_by","coverage_verified","dates_verified","premium_verified","evidence_reference","notes"]);
 for(const key of ["coverage_verified","dates_verified","premium_verified"])if(input[key]!==true)throw new HttpError(400,"Confirm active coverage, policy dates, and annual premium comparison before completing the check.");
 const reviewed=day(input.reviewed_on);if(reviewed>today)throw new HttpError(400,"The review date cannot be in the future.");
 return {expected_updated_at:insuranceExpectedVersion(input.expected_updated_at),reviewed_on:reviewed,reviewed_by:text(input.reviewed_by,"reviewer",150,true),coverage_verified:true,dates_verified:true,premium_verified:true,evidence_reference:text(input.evidence_reference,"review evidence",2000,true),notes:text(input.notes??"","review notes",4000)};
}
export function insuranceError(error:{message:string;code?:string}|null){if(!error)return;if(error.message.includes("INSURANCE_CONFLICT:"))throw new HttpError(409,error.message.split("INSURANCE_CONFLICT:")[1].trim().slice(0,300));if(error.message.includes("INSURANCE:"))throw new HttpError(400,error.message.split("INSURANCE:")[1].trim().slice(0,300));throw new HttpError(503,"The insurance tracker could not be saved. Reload and try again, or ask the owner to check storage access.");}
export async function insuranceRows(db:DatabaseClient,workspaceId:string,table:"property_insurance_policies"|"insurance_policy_reviews"){
 const rows:Input[]=[];for(let offset=0;offset<20000;offset+=1000){const {data,error}=await db.from(table).select("*").eq("workspace_id",workspaceId).order("id").range(offset,offset+999);if(error)throw new HttpError(503,"Insurance checks are unavailable. Ask the owner to finish setup or restore storage access.");rows.push(...(data??[]));if((data??[]).length<1000)return rows;}
 throw new HttpError(503,"Insurance history exceeds the current view limit. Enable pagination before continuing.");
}
export async function insuranceData(db:DatabaseClient,workspaceId:string):Promise<InsuranceData>{const [properties,policies,reviews]=await Promise.all([portfolioRows(db,workspaceId,"properties"),insuranceRows(db,workspaceId,"property_insurance_policies"),insuranceRows(db,workspaceId,"insurance_policy_reviews")]);return {properties,policies,reviews,today:insuranceToday()} as InsuranceData;}
export async function insurancePolicy(db:DatabaseClient,workspaceId:string,id:string){const {data,error}=await db.from("property_insurance_policies").select("*").eq("workspace_id",workspaceId).eq("id",uuid(id,"insurance policy")).maybeSingle();if(error)throw new HttpError(503,"Insurance records are unavailable. Try again after storage access is restored.");if(!data)throw new HttpError(404,"Insurance policy not found.");return data;}
