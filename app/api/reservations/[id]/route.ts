import {authorize} from '@/lib/server/db';
import {body,dbError,failure,HttpError,json,uuid} from '@/lib/server/http';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params,input=await body(req);uuid(id);
 if(input.status!=='cancelled')throw new HttpError(400,'Only cancellation is supported here');
 const {data:reservation}=await db.from('reservations').select('id,feed_id').eq('id',id).eq('workspace_id',workspaceId).maybeSingle();
 if(!reservation)throw new HttpError(404,'Reservation not found');
 if(reservation.feed_id)throw new HttpError(400,'Cancel this reservation in Airbnb or Vrbo, then sync again.');
 const {data,error}=await db.from('reservations').update({status:'cancelled',updated_at:new Date().toISOString()}).eq('id',id).eq('workspace_id',workspaceId).select().single();dbError(error);return json({reservation:data});
 }catch(e){return failure(e);}}
