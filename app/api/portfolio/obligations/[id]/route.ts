import {authorize} from '@/lib/server/db';
import {body,failure,HttpError,json,uuid} from '@/lib/server/http';
import {obligationValues,portfolioError,portfolioParents,portfolioRecord} from '@/lib/server/portfolio';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params;uuid(id);
 const existing=await portfolioRecord(db,workspaceId,'property_obligations',id),values=obligationValues(await body(req),existing);await portfolioParents(db,workspaceId,values.property_id);
 const {data,error}=await db.from('property_obligations').update(values).eq('id',id).eq('workspace_id',workspaceId).eq('updated_at',existing.updated_at).select('*').single();
 if(error?.code==='ROW_COUNT')throw new HttpError(409,'This obligation changed while you were saving. Refresh the tracker and try again.');
 portfolioError(error);return json({obligation:data});
}catch(e){return failure(e);}}
