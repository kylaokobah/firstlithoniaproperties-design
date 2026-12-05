import {randomBytes} from 'node:crypto';
import {authorize} from '@/lib/server/db';
import {validateFeedUrl} from '@/lib/server/calendar';
import {body,dbError,failure,HttpError,json,text,uuid} from '@/lib/server/http';
import type {DatabaseClient} from '@/lib/server/postgres-query';
const feedMetadata='id,property_id,unit_id,channel,label,export_token,enabled,archived_at,last_success_at,last_attempt_at,error';
async function changeArchive(db:DatabaseClient,workspaceId:string,id:string,restore:boolean){
 const {data,error}=await db.rpc('archive_calendar_feed',{p_workspace:workspaceId,p_feed:id,p_restore:restore});
 if(error?.message.includes('CALENDAR_NOT_FOUND:'))throw new HttpError(404,'Calendar not found');
 if(error||!data)throw new HttpError(503,'The calendar connection could not be updated. Refresh and try again.');
 return data as {feed_id:string;archived_at:string|null;enabled:boolean;released_reservations:number};
}
export async function DELETE(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params;uuid(id);
 return json({archived:true,...await changeArchive(db,workspaceId,id,false)});
 }catch(e){return failure(e);}}
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params,input=await body(req);uuid(id);
 const {data:feed}=await db.from('feeds').select('*').eq('id',id).eq('workspace_id',workspaceId).maybeSingle();if(!feed)throw new HttpError(404,'Calendar not found');
 if(input.restore!==undefined){
  if(input.restore!==true||Object.keys(input).length!==1)throw new HttpError(400,'Restore the calendar separately from other changes.');
  await changeArchive(db,workspaceId,id,true);
  const {data:restored,error}=await db.from('feeds').select(feedMetadata).eq('id',id).eq('workspace_id',workspaceId).single();
  if(error||!restored)throw new HttpError(503,'The calendar was restored but its details could not be loaded. Refresh the workspace.');
  return json({feed:restored});
 }
 if(feed.archived_at)throw new HttpError(409,'Restore this calendar before editing or resuming it.');
 const updates:Record<string,unknown>={};
 if(input.label!==undefined)updates.label=text(input.label,'calendar label',120,true);
 if(input.url!==undefined){try{updates.url=validateFeedUrl(text(input.url,'calendar URL',3000,true),feed.channel);updates.last_success_at=null;updates.error=null;updates.sync_lease_token=null;updates.sync_lease_until=null;}catch(e){throw new HttpError(400,(e as Error).message);}}
 if(input.enabled!==undefined){if(typeof input.enabled!=='boolean')throw new HttpError(400,'Choose a valid sync setting');updates.enabled=input.enabled;if(!input.enabled||!feed.enabled){updates.sync_lease_token=null;updates.sync_lease_until=null;}if(input.enabled&&!feed.enabled){updates.last_success_at=null;updates.error=null;}}
 if(input.rotate_token===true)updates.export_token=randomBytes(32).toString('hex');
 if(!Object.keys(updates).length)throw new HttpError(400,'Choose a calendar field to update');
 const {data,error}=await db.from('feeds').update(updates).eq('id',id).eq('workspace_id',workspaceId).eq('archived_at',null).select(feedMetadata).single();
 if(error?.code==='ROW_COUNT')throw new HttpError(409,'This calendar was removed or changed. Refresh its connection.');
 dbError(error);return json({feed:data});
 }catch(e){return failure(e);}}
