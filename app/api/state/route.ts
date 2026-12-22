import { authorize, allReservations } from '@/lib/server/db';
import { findConflicts } from '@/lib/server/calendar';
import { failure, HttpError, json } from '@/lib/server/http';
import { calendarFeedMetadata } from '@/lib/calendar-export';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{
 const {db,workspaceId}=await authorize(req);
 const [properties,contacts,feeds,reservations]=await Promise.all([
  db.from('properties').select('*').eq('workspace_id',workspaceId).eq('rental_type','furnished').order('name'),
  db.from('contacts').select('*').eq('workspace_id',workspaceId).order('name'),
  db.from('feeds').select('id,property_id,unit_id,channel,label,export_token,enabled,last_success_at,last_attempt_at,error,url').eq('workspace_id',workspaceId).eq('archived_at',null).order('label'),
  allReservations(db,workspaceId),
 ]);
 if(properties.error?.code==='42703'||properties.error?.message.includes('rental_type'))throw new HttpError(503,'Run the All Properties database migration (002_portfolio.sql) to finish setup.');
 if(properties.error||contacts.error||feeds.error)throw new HttpError(500,'Workspace records could not be loaded');
 const ids=(properties.data||[]).map(p=>p.id);
 const units=ids.length?await db.from('units').select('id,property_id,name').in('property_id',ids).order('name'):{data:[],error:null};
 if(units.error)throw new HttpError(500,'Rooms could not be loaded');
 const furnishedIds=new Set(ids),furnishedReservations=reservations.filter(r=>furnishedIds.has(r.property_id));
 return json({properties:properties.data||[],units:units.data||[],contacts:contacts.data||[],feeds:(feeds.data||[]).filter(f=>furnishedIds.has(f.property_id)).map(calendarFeedMetadata),reservations:furnishedReservations,issues:findConflicts(furnishedReservations)});
 }catch(e){return failure(e);}}
