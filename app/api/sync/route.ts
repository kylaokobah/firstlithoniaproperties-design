import {authorize} from '@/lib/server/db';
import {body,failure,HttpError,json,uuid} from '@/lib/server/http';
import {syncFeeds} from '@/lib/server/sync';
export const maxDuration=60;
export async function POST(req:Request){try{
 const {db,workspaceId}=await authorize(req),input=await body(req);
 let query=db.from('feeds').select('*').eq('workspace_id',workspaceId).eq('enabled',true);
 if(input.feed_id)query=query.eq('id',uuid(input.feed_id,'calendar'));
 const {data,error}=await query.limit(500);if(error)throw new HttpError(500,'Calendars could not be loaded');
 return json({results:await syncFeeds(db,data||[])});
 }catch(e){return failure(e);}}
