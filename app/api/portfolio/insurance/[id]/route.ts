import {authorize} from "@/lib/server/db";
import {body,failure,json,uuid} from "@/lib/server/http";
import {insuranceError,insuranceExpectedVersion,insurancePolicy,insurancePolicyValues} from "@/lib/server/insurance";
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{const {db,workspaceId}=await authorize(req),{id}=await params;uuid(id);const existing=await insurancePolicy(db,workspaceId,id),input=await body(req),values=insurancePolicyValues(input,existing);const {data,error}=await db.rpc("save_insurance_policy",{p_workspace:workspaceId,p_id:id,p_values:values,p_expected_updated_at:insuranceExpectedVersion(input.expected_updated_at)});insuranceError(error);return json({policy:data});}catch(error){return failure(error);}}
