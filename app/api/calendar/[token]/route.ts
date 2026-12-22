import {admin,allReservations} from '@/lib/server/db';
import {availabilityIcs} from '@/lib/server/calendar';
import {failure,HttpError} from '@/lib/server/http';
import {calendarExportToken,calendarExportUnavailable} from '@/lib/calendar-export';
export const dynamic='force-dynamic';
export async function GET(_req:Request,{params}:{params:Promise<{token:string}>}){try{
 const token=calendarExportToken((await params).token);if(!token)throw new HttpError(404,'Calendar not found');
 const db=admin(),{data:feed,error}=await db.from('feeds').select('id,workspace_id,property_id,unit_id,channel,enabled,url,last_success_at').eq('export_token',token).eq('archived_at',null).maybeSingle();
 if(error||!feed||!feed.enabled)throw new HttpError(404,'Calendar not found');
 const unavailable=calendarExportUnavailable(feed);if(unavailable)return unavailable;
 const rows=(await allReservations(db,feed.workspace_id)).filter(r=>r.property_id===feed.property_id);
 return new Response(availabilityIcs(rows,feed),{headers:{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'inline; filename="cohost-availability.ics"','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'}});
 }catch(e){return failure(e);}}
