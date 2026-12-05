import {randomBytes} from 'node:crypto';
import {authorize} from '@/lib/server/db';
import {validateFeedUrl} from '@/lib/server/calendar';
import {body,dbError,failure,HttpError,json,text,uuid} from '@/lib/server/http';
export async function PATCH(req:Request,{params}:{params:Promise<{id:string}>}){try{
 const {db,workspaceId}=await authorize(req),{id}=await params,input=await body(req);uuid(id);
 const {data:feed}=await db.from('feeds').select('*').eq('id',id).eq('workspace_id',workspaceId).maybeSingle();if(!feed)throw new HttpError(404,'Calendar not found');
 const updates:Record<string,unknown>={};
 if(input.label!==undefined)updates.label=text(input.label,'calendar label',120,true);
 if(input.url!==undefined){try{updates.url=validateFeedUrl(text(input.url,'calendar URL',3000,true),feed.channel);updates.last_success_at=null;updates.error=null;updates.sync_lease_token=null;updates.sync_lease_until=null;}catch(e){throw new HttpError(400,(e as Error).message);}}
 if(input.enabled!==undefined){if(typeof input.enabled!=='boolean')throw new HttpError(400,'Choose a valid sync setting');updates.enabled=input.enabled;if(!input.enabled||!feed.enabled){updates.sync_lease_token=null;updates.sync_lease_until=null;}if(input.enabled&&!feed.enabled){updates.last_success_at=null;updates.error=null;}}
 if(input.rotate_token===true)updates.export_token=randomBytes(32).toString('hex');
 if(!Object.keys(updates).length)throw new HttpError(400,'Choose a calendar field to update');
 const {data,error}=await db.from('feeds').update(updates).eq('id',id).eq('workspace_id',workspaceId).select('id,property_id,unit_id,channel,label,export_token,enabled,last_success_at,last_attempt_at,error').single();dbError(error);return json({feed:data});
 }catch(e){return failure(e);}}
