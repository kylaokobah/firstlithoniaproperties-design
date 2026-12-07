import {authorize} from "@/lib/server/db";
import {failure,json,uuid} from "@/lib/server/http";
import {cashReportMonth,loadMonthlyCashData,monthlyCashBody,monthlyCashSaveValues,saveMonthlyCashReport} from "@/lib/server/monthly-cash";
export const dynamic="force-dynamic";
export async function GET(req:Request){try{const {db,workspaceId}=await authorize(req),url=new URL(req.url),propertyId=uuid(url.searchParams.get("property_id"),"property"),month=cashReportMonth(url.searchParams.get("month"));return json(await loadMonthlyCashData(db,workspaceId,propertyId,month,url.searchParams.get("as_of_date")||undefined));}catch(e){return failure(e);}}
export async function POST(req:Request){try{const {db,workspaceId}=await authorize(req),values=monthlyCashSaveValues(await monthlyCashBody(req));return json({report:await saveMonthlyCashReport(db,workspaceId,values)});}catch(e){return failure(e);}}
