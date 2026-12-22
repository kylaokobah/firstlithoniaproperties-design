import {authorize} from "@/lib/server/db";
import {body,failure,HttpError,json,uuid} from "@/lib/server/http";
import {insuranceError,insurancePolicy,insuranceReviewValues} from "@/lib/server/insurance";
import {insuranceReviewIssues} from "@/lib/insurance";
import type {InsurancePolicy} from "@/lib/insurance-types";
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){try{const {db,workspaceId,userId}=await authorize(req),{id}=await params;uuid(id);const values=insuranceReviewValues(await body(req));const policy=await insurancePolicy(db,workspaceId,id),issues=insuranceReviewIssues(policy as InsurancePolicy,undefined,values);if(issues.length)throw new HttpError(400,issues[0]);const {expected_updated_at,...review}=values;const {data,error}=await db.rpc("complete_insurance_review",{p_workspace:workspaceId,p_policy:id,p_values:review,p_actor:userId,p_expected_updated_at:expected_updated_at});insuranceError(error);return json(data);}catch(error){return failure(error);}}
