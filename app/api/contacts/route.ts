import {authorize,propertyFor} from '@/lib/server/db';
import {contactInput} from '@/lib/server/contacts';
import {body,dbError,failure,json} from '@/lib/server/http';
export async function POST(req:Request){try{
 const {db,workspaceId}=await authorize(req),input=contactInput(await body(req));
 if(input.property_id)await propertyFor(db,workspaceId,input.property_id as string);
 const {data,error}=await db.from('contacts').insert({...input,workspace_id:workspaceId}).select().single();dbError(error);return json({contact:data},201);
 }catch(e){return failure(e);}}
