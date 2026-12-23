import {randomUUID} from 'node:crypto';
import type { DatabaseClient } from './postgres';
import { parseCalendar, validateFeedUrl } from './calendar';
import type { Feed } from './types';
const MAX_BYTES=2_000_000;
export async function downloadFeed(feed:Feed){
 const url=validateFeedUrl(feed.url,feed.channel);
 const response=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{Accept:'text/calendar','User-Agent':'CoHostCalendarSync/1.0'}});
 if(!response.ok)throw new Error(`Calendar download failed (HTTP ${response.status}). Existing blocks were retained.`);
 if(Number(response.headers.get('content-length')||0)>MAX_BYTES)throw new Error('Calendar is too large. Existing blocks were retained.');
 const reader=response.body?.getReader();if(!reader)throw new Error('The calendar was empty. Existing blocks were retained.');
 let size=0;const chunks:Uint8Array[]=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)throw new Error('Calendar is too large. Existing blocks were retained.');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
 const joined=new Uint8Array(size);let cursor=0;for(const chunk of chunks){joined.set(chunk,cursor);cursor+=chunk.byteLength;}
 return parseCalendar(new TextDecoder('utf-8',{fatal:true}).decode(joined),feed.channel);
}
export async function syncFeed(db:DatabaseClient,feed:Feed){
 const lease=randomUUID();
 const {data:acquired,error:leaseError}=await db.rpc('acquire_feed_sync',{p_feed:feed.id,p_lease:lease,p_url:feed.url});
 if(leaseError)return {id:feed.id,ok:false,error:'Calendar sync could not start. Check the database migration. Existing blocks were retained.'};
 if(!acquired)return {id:feed.id,ok:true,skipped:true,message:'A sync is already running or this connection changed. Retry after it finishes.'};
 try{
  const events=await downloadFeed(feed);
  const {data,error}=await db.rpc('apply_feed_snapshot',{p_feed:feed.id,p_events:events,p_lease:lease});
  if(error)throw new Error('The calendar could not be saved. Its connection may have changed or the sync lease expired. Existing blocks were retained.');
  return {id:feed.id,ok:true,events:data as number};
 }catch(error){
  // Never persist exception strings that could contain a private subscription URL.
  const safe=error instanceof Error&&/^(Use |Copy |Enter |Calendar |A calendar |This feed |The channel |The calendar )/.test(error.message)?error.message:'Calendar sync failed. Check the export link and try again. Existing blocks were retained.';
  await db.rpc('fail_feed_sync',{p_feed:feed.id,p_lease:lease,p_error:safe});
  return {id:feed.id,ok:false,error:safe};
 }
}
export async function syncFeeds(db:DatabaseClient,feeds:Feed[]){
 const results=[];const deadline=Date.now()+45000;
 for(let i=0;i<feeds.length;i+=3){
  if(Date.now()>deadline){results.push(...feeds.slice(i).map(f=>({id:f.id,ok:false,error:'Sync deferred to the next run. Existing blocks retained.'})));break;}
  results.push(...await Promise.all(feeds.slice(i,i+3).map(feed=>syncFeed(db,feed))));
 }
 return results;
}
