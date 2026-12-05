import {authorize} from '@/lib/server/db';
import {body,failure,json} from '@/lib/server/http';
import {obligationValues,portfolioError,portfolioParents} from '@/lib/server/portfolio';
export async function POST(req:Request){try{
 const {db,workspaceId}=await authorize(req),values=obligationValues(await body(req));await portfolioParents(db,workspaceId,values.property_id);
 const {data,error}=await db.from('property_obligations').insert({...values,workspace_id:workspaceId}).select('*').single();portfolioError(error);return json({obligation:data},201);
}catch(e){return failure(e);}}
