import {authorize,propertyFor,verifyUnit} from '@/lib/server/db';
import {validateFeedUrl} from '@/lib/server/calendar';
import {body,dbError,failure,HttpError,json,optionalUuid,text,uuid} from '@/lib/server/http';
export async function GET(req:Request){try{
 const {db,workspaceId}=await authorize(req);
 if(new URL(req.url).searchParams.get('archived')!=='true')throw new HttpError(400,'Choose the removed calendar view.');
 const {data,error}=await db.from('feeds').select('id,property_id,unit_id,channel,label,archived_at').eq('workspace_id',workspaceId).neq('archived_at',null).order('archived_at',{ascending:false}).order('id');
 if(error)throw new HttpError(503,'Removed calendars could not be loaded.');
 return json({feeds:data||[]});
 }catch(e){return failure(e);}}
export async function POST(req:Request){try{
 const {db,workspaceId}=await authorize(req),input=await body(req),propertyId=uuid(input.property_id,'property'),unitId=optionalUuid(input.unit_id,'room');
 if(input.channel!=='airbnb'&&input.channel!=='vrbo')throw new HttpError(400,'Choose Airbnb or Vrbo');
 if(input.channel==='vrbo'&&unitId)throw new HttpError(400,'Vrbo supports whole-property listings. Choose the entire property.');
 const property=await propertyFor(db,workspaceId,propertyId);await verifyUnit(db,property,unitId);
 let url:string;try{url=validateFeedUrl(text(input.url,'calendar URL',3000,true),input.channel);}catch(e){throw new HttpError(400,(e as Error).message);}
 const {data,error}=await db.rpc('create_calendar_feed',{p_workspace:workspaceId,p_property:propertyId,p_unit:unitId,p_channel:input.channel,p_label:text(input.label,'calendar label',120,true),p_url:url});
 if(error?.code==='23505')throw new HttpError(409,'A calendar already exists for this channel and listing. Edit it or restore it from Archived calendars.');dbError(error);const {url:privateUrl,...safeFeed}=data;void privateUrl;return json({feed:safeFeed},201);
 }catch(e){return failure(e);}}
