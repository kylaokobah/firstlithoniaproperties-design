import {authorize,propertyFor} from '@/lib/server/db';
import {contactInput} from '@/lib/server/contacts';
import {body,dbError,failure,json,uuid} from '@/lib/server/http';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params,input=contactInput(await body(req),true);uuid(id);
 if(input.property_id)await propertyFor(db,workspaceId,input.property_id as string);
 const {data,error}=await db.from('contacts').update(input).eq('id',id).eq('workspace_id',workspaceId).select().single();dbError(error);return json({contact:data});
 }catch(e){return failure(e);}}
