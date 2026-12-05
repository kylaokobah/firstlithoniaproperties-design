import {authorize,propertyFor,verifyUnit} from '@/lib/server/db';
import {body,day,dbError,failure,HttpError,json,optionalUuid,text,uuid} from '@/lib/server/http';
export async function POST(req:Request){try{
 const {db,workspaceId}=await authorize(req),input=await body(req);
 const propertyId=uuid(input.property_id,'property'),unitId=optionalUuid(input.unit_id,'room'),start=day(input.check_in),end=day(input.check_out);
 const property=await propertyFor(db,workspaceId,propertyId);await verifyUnit(db,property,unitId);
 if(end<=start)throw new HttpError(400,'Check-out must be after check-in');
 if(!['direct','owner'].includes(String(input.channel)))throw new HttpError(400,'Choose Direct or Owner block. Channel reservations are imported from calendars.');
 const {data,error}=await db.rpc('create_reservation',{p_workspace:workspaceId,p_property:propertyId,p_unit:unitId,p_guest:text(input.guest_name,'guest name',150,true),p_start:start,p_end:end,p_channel:input.channel,p_notes:text(input.notes??'','notes',2000)});
 dbError(error);return json({reservation:data},201);
 }catch(e){return failure(e);}}
