import { authorize } from "@/lib/server/db";
import { failure, HttpError, uuid } from "@/lib/server/http";
import { monthlyCashVersion } from "@/lib/server/monthly-cash";
import { buildMonthlyCashPdf, monthlyCashPdfFilename } from "@/lib/server/monthly-cash-pdf";

export const dynamic="force-dynamic";
export const runtime="nodejs";
export const maxDuration=60;
export async function GET(req:Request,{params}:{params:Promise<{id:string}>}){
  try{
    const {db,workspaceId}=await authorize(req),{id}=await params;
    const raw=new URL(req.url).searchParams.get("version");
    if(!raw||!/^[1-9]\d{0,8}$/.test(raw))throw new HttpError(400,"Choose a saved monthly report version.");
    const snapshot=await monthlyCashVersion(db,workspaceId,uuid(id,"monthly report"),Number(raw));
    const bytes=await buildMonthlyCashPdf(snapshot);
    return new Response(new Uint8Array(bytes),{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="${monthlyCashPdfFilename(snapshot)}"`,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox"}});
  }catch(error){return failure(error);}
}
