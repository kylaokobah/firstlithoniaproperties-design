import {authorize,propertyFor} from '@/lib/server/db';
import {body,dbError,failure,HttpError,json,text,uuid} from '@/lib/server/http';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params,input=await body(req);uuid(id);await propertyFor(db,workspaceId,id);
 const updates:Record<string,unknown>={};
 if(input.name!==undefined)updates.name=text(input.name,'property name',100,true);
 if(input.location!==undefined)updates.location=text(input.location,'location',200);
 if(input.shared!==undefined){
  if(typeof input.shared!=='boolean')throw new HttpError(400,'Choose a valid rental mode');
  updates.shared=input.shared;
 }
 if(Object.keys(updates).length===0)throw new HttpError(400,'Choose a property field to update');
 const {data,error}=await db.rpc('configure_property',{p_workspace:workspaceId,p_property:id,p_updates:updates});dbError(error);return json({property:data});
 }catch(e){return failure(e);}}
