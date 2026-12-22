import {authorize} from "@/lib/server/db";
import {body,failure,json} from "@/lib/server/http";
import {insuranceData,insuranceError,insurancePolicyValues} from "@/lib/server/insurance";
export const dynamic="force-dynamic";
export async function GET(req:Request){try{const {db,workspaceId}=await authorize(req);return json(await insuranceData(db,workspaceId));}catch(error){return failure(error);}}
export async function POST(req:Request){try{const {db,workspaceId}=await authorize(req),values=insurancePolicyValues(await body(req));const {data,error}=await db.rpc("save_insurance_policy",{p_workspace:workspaceId,p_id:null,p_values:values,p_expected_updated_at:null});insuranceError(error);return json({policy:data},201);}catch(error){return failure(error);}}
