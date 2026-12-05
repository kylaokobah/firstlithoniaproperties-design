import {authorize} from '@/lib/server/db';
import {body,dbError,failure,HttpError,json,text,uuid} from '@/lib/server/http';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params,input=await body(req);uuid(id);
 const {data:unit}=await db.from('units').select('id,property_id,properties!inner(workspace_id)').eq('id',id).eq('properties.workspace_id',workspaceId).maybeSingle();
 if(!unit)throw new HttpError(404,'Room not found');
 const {data,error}=await db.from('units').update({name:text(input.name,'room name',80,true)}).eq('id',id).select('id,property_id,name').single();dbError(error);return json({unit:data});
 }catch(e){return failure(e);}}
