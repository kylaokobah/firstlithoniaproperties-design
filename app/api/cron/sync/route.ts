import {timingSafeEqual} from 'node:crypto';
import {admin} from '@/lib/server/db';
import {failure,HttpError,json} from '@/lib/server/http';
import {syncFeeds} from '@/lib/server/sync';
export const dynamic='force-dynamic';export const maxDuration=60;
export async function GET(req:Request){try{
 const secret=process.env.CRON_SECRET;if(!secret||secret.length<32)throw new HttpError(503,'Scheduled sync is not configured');
 const expected=Buffer.from(`Bearer ${secret}`),given=Buffer.from(req.headers.get('authorization')||'');
 if(expected.length!==given.length||!timingSafeEqual(expected,given))throw new HttpError(401,'Unauthorized');
 const db=admin(),{data,error}=await db.from('feeds').select('*').eq('enabled',true).order('last_attempt_at',{ascending:true,nullsFirst:true}).limit(100);
 if(error)throw new HttpError(500,'Calendars could not be loaded');const results=await syncFeeds(db,data||[]);
 return json({synced:results.filter(r=>r.ok&&!('skipped' in r)).length,failed:results.filter(r=>!r.ok).length});
 }catch(e){return failure(e);}}
