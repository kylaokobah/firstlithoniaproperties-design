import {authorize} from '@/lib/server/db';
import {body,failure,json} from '@/lib/server/http';
import {portfolioError,portfolioParents,serviceValues} from '@/lib/server/portfolio';
export async function POST(req:Request){try{
 const {db,workspaceId}=await authorize(req),values=serviceValues(await body(req));await portfolioParents(db,workspaceId,values.property_id,values.vendor_contact_id);
 const {data,error}=await db.from('property_services').insert({...values,workspace_id:workspaceId}).select('*').single();portfolioError(error);return json({service:data},201);
}catch(e){return failure(e);}}
