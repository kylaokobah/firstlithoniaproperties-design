import {authorize} from '@/lib/server/db';
import {body,failure,HttpError,json,uuid} from '@/lib/server/http';
import {portfolioError,portfolioParents,portfolioRecord,serviceValues} from '@/lib/server/portfolio';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params;uuid(id);
 const existing=await portfolioRecord(db,workspaceId,'property_services',id),values=serviceValues(await body(req),existing);await portfolioParents(db,workspaceId,values.property_id,values.vendor_contact_id);
 const {data,error}=await db.from('property_services').update(values).eq('id',id).eq('workspace_id',workspaceId).eq('updated_at',existing.updated_at).select('*').single();
 if(error?.code==='ROW_COUNT')throw new HttpError(409,'This service record changed while you were saving. Refresh the tracker and try again.');
 portfolioError(error);return json({service:data});
}catch(e){return failure(e);}}
