import {authorize} from '@/lib/server/db';
import {body,failure,json,uuid} from '@/lib/server/http';
import {saveReservationOperations} from '@/lib/server/reservation-operations';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params,input=await body(req);uuid(id);
 return json({reservation:await saveReservationOperations(db,workspaceId,id,input)});
 }catch(e){return failure(e);}}
