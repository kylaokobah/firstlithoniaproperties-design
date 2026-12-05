import { NextResponse } from 'next/server';
export class HttpError extends Error { constructor(public status:number,message:string){super(message);} }
export function json(value:unknown,status=200){return NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});}
export function failure(error:unknown){
 if(error instanceof HttpError)return json({error:error.message},error.status);
 console.error('CoHost request failed',error instanceof Error?error.name:'UnknownError');
 return json({error:'The request could not be completed. Check the database setup and try again.'},500);
}
export async function body(req:Request):Promise<Record<string,unknown>>{
 const size=Number(req.headers.get('content-length')||0); if(size>32000)throw new HttpError(413,'Request is too large');
 let value; try{ const raw=await req.text();if(raw.length>32000)throw new Error();value=JSON.parse(raw);}catch{throw new HttpError(400,'Send a valid JSON object');}
 if(!value||Array.isArray(value)||typeof value!=='object')throw new HttpError(400,'Send a valid JSON object');
 return value as Record<string,unknown>;
}
export function text(value:unknown,label:string,max=500,required=false):string{
 if(typeof value!=='string'||value.length>max||(required&&!value.trim()))throw new HttpError(400,`Enter a valid ${label}`);
 return value.trim();
}
export function uuid(value:unknown,label='record'):string{
 if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw new HttpError(400,`Select a valid ${label}`);return value;
}
export function optionalUuid(value:unknown,label='record'):string|null{return value==null||value===''?null:uuid(value,label);}
export function day(value:unknown):string{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw new HttpError(400,'Use a valid date in YYYY-MM-DD format');return value;
}
export function dbError(error:{message:string}|null){if(!error)return;if(error.message.includes('STALE_CALENDAR:'))throw new HttpError(409,'Refresh the connected calendars before adding a direct booking. A calendar has not synced, has an error, or is more than 30 minutes old. Owner blocks are still available to close inventory.');if(error.message.includes('CONFLICT:'))throw new HttpError(409,'Those dates overlap an existing reservation or property block.');throw new HttpError(400,'The change could not be saved. Check the selected property, room, and dates.');}
