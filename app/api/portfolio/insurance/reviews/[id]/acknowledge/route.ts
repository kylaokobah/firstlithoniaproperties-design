import {authorize} from "@/lib/server/db";
import {body,failure,json,uuid} from "@/lib/server/http";
import {insuranceError,insuranceOnly} from "@/lib/server/insurance";
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){try{const {db,workspaceId,userId}=await authorize(req),{id}=await params;uuid(id);insuranceOnly(await body(req),[]);const {data,error}=await db.rpc("acknowledge_insurance_increase",{p_workspace:workspaceId,p_review:id,p_actor:userId});insuranceError(error);return json({review:data});}catch(error){return failure(error);}}
