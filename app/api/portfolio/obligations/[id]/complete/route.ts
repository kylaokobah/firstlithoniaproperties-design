import {authorize} from '@/lib/server/db';
import {body,failure,json,uuid} from '@/lib/server/http';
import {completionValues,portfolioError} from '@/lib/server/portfolio';
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params;uuid(id);
 const values=completionValues(await body(req));
 const {data,error}=await db.rpc('complete_property_obligation',{p_workspace:workspaceId,p_id:id,p_completed:values.completed_date,p_create_next:values.create_next,p_next_due:values.next_due_date});portfolioError(error);return json(data);
}catch(e){return failure(e);}}
