import type { SupabaseClient } from '@supabase/supabase-js';
import { day, HttpError, optionalUuid, text, uuid } from './http';

type Input=Record<string,unknown>;
export const propertyTypes=['furnished','unfurnished','other'] as const;
export const serviceCategories=['maintenance','repair','inspection','cleaning','other'] as const;
export const servicePriorities=['low','normal','urgent'] as const;
export const serviceStatuses=['open','scheduled','in_progress','completed','cancelled'] as const;
export const obligationKinds=['property_tax','county_license','state_license','insurance','inspection','other'] as const;
export const recurrences=['none','monthly','quarterly','annual'] as const;
export const obligationStatuses=['open','completed','not_applicable'] as const;
function choice(value:unknown,options:readonly string[],label:string){if(typeof value!=='string'||!options.includes(value))throw new HttpError(400,'Choose a valid '+label);return value;}
function optionalDay(value:unknown){return value==null||value===''?null:day(value);}
export function money(value:unknown,label='amount'):number|null{
 if(value==null||value==='')return null;
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1_000_000_000||Math.abs(value*100-Math.round(value*100))>0.00001)throw new HttpError(400,'Enter a non-negative '+label+' with at most two decimal places, or leave it blank.');
 return value;
}
function count(value:unknown,label:string,integer=false){if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>30||(integer&&!Number.isInteger(value)))throw new HttpError(400,'Enter a valid '+label+' between 0 and 30');return value;}
function link(value:unknown){const raw=text(value??'','document link',2000);if(!raw)return '';let url:URL;try{url=new URL(raw);}catch{throw new HttpError(400,'Use a full HTTPS document link');}if(url.protocol!=='https:'||url.username||url.password)throw new HttpError(400,'Use a full HTTPS document link without embedded credentials');return url.toString();}
function only(input:Input,keys:string[]){if(Object.keys(input).some(key=>!keys.includes(key)))throw new HttpError(400,'This form contains an unsupported field');}
export function propertyValues(input:Input,partial=false){
 only(input,['name','location','rental_type','county','state','notes','bedrooms','bathrooms','color']);
 const values:Input={};
 for(const [key,max] of [['name',100],['location',200],['county',100],['state',100],['notes',4000]] as const)if(input[key]!==undefined||!partial)values[key]=text(input[key]??'',key,max,key==='name');
 if(input.rental_type!==undefined||!partial)values.rental_type=choice(input.rental_type??'unfurnished',propertyTypes,'property type');
 if(input.bedrooms!==undefined||!partial)values.bedrooms=count(input.bedrooms??0,'bedroom count',true);
 if(input.bathrooms!==undefined||!partial)values.bathrooms=count(input.bathrooms??0,'bathroom count');
 if(input.color!==undefined||!partial){const color=input.color??'#71839a';if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw new HttpError(400,'Choose a valid property color');values.color=color;}
 if(!Object.keys(values).length)throw new HttpError(400,'Choose a property field to update');
 return values;
}
export function serviceValues(input:Input,existing?:Input){
 only(input,['property_id','title','category','priority','status','requested_date','due_date','completed_date','vendor_contact_id','assignee','cost','notes']);
 const value={...existing,...input};const status=choice(value.status??'open',serviceStatuses,'service status'),requested=day(value.requested_date);
 const completed=status==='completed'?day(value.completed_date):null;
 if(completed&&completed<requested)throw new HttpError(400,'Completion cannot be before the requested date');
 if(existing&&input.property_id!==undefined&&input.property_id!==existing.property_id)throw new HttpError(400,'A service record cannot be moved to another property');
 return {
  property_id:uuid(value.property_id,'property'),title:text(value.title,'service title',200,true),
  category:choice(value.category??'maintenance',serviceCategories,'service category'),priority:choice(value.priority??'normal',servicePriorities,'priority'),
  status,requested_date:requested,due_date:optionalDay(value.due_date),completed_date:completed,
  vendor_contact_id:optionalUuid(value.vendor_contact_id,'vendor contact'),assignee:text(value.assignee??'','assignee',150),
  cost:money(value.cost,'service cost'),notes:text(value.notes??'','notes',4000)
 };
}
export function obligationValues(input:Input,existing?:Input){
 only(input,['property_id','title','kind','jurisdiction','reference_number','due_date','amount','recurrence','status','completed_date','notes','document_url']);
 const value={...existing,...input},status=choice(value.status??'open',obligationStatuses,'obligation status');
 if(existing&&input.property_id!==undefined&&input.property_id!==existing.property_id)throw new HttpError(400,'An obligation cannot be moved to another property');
 return {
  property_id:uuid(value.property_id,'property'),title:text(value.title,'obligation title',200,true),kind:choice(value.kind,obligationKinds,'obligation type'),
  jurisdiction:text(value.jurisdiction??'','jurisdiction',200),reference_number:text(value.reference_number??'','reference number',150),
  due_date:day(value.due_date),amount:money(value.amount),recurrence:choice(value.recurrence??'none',recurrences,'repeat interval'),
  status,completed_date:status==='completed'?day(value.completed_date):null,notes:text(value.notes??'','notes',4000),document_url:link(value.document_url)
 };
}
export function completionValues(input:Input){
 only(input,['completed_date','create_next','next_due_date']);
 if(typeof input.create_next!=='boolean')throw new HttpError(400,'Choose whether to create the next renewal');
 const next=optionalDay(input.next_due_date);if(input.create_next&&!next)throw new HttpError(400,'Confirm the next due date');if(!input.create_next&&next)throw new HttpError(400,'Select create next renewal to use a next due date');
 return {completed_date:day(input.completed_date),create_next:input.create_next,next_due_date:next};
}
export async function portfolioRows(db:SupabaseClient,workspaceId:string,table:'properties'|'property_services'|'property_obligations'){
 const rows:Input[]=[];
 for(let offset=0;offset<20000;offset+=1000){const {data,error}=await db.from(table).select('*').eq('workspace_id',workspaceId).order('id').range(offset,offset+999);if(error)throw new HttpError(503,'Run the All Properties database migration (002_portfolio.sql) to finish setup.');rows.push(...(data??[]));if((data??[]).length<1000)return rows;}
 throw new HttpError(503,'This portfolio exceeds the current record limit. Archive older records or enable pagination before continuing.');
}
export async function portfolioRecord(db:SupabaseClient,workspaceId:string,table:'property_services'|'property_obligations',id:string){
 const {data,error}=await db.from(table).select('*').eq('id',id).eq('workspace_id',workspaceId).maybeSingle();if(error)throw new HttpError(503,'The property tracker could not be loaded. Check database migration 002.');if(!data)throw new HttpError(404,'Record not found');return data as Input;
}
export async function portfolioParents(db:SupabaseClient,workspaceId:string,propertyId:string,contactId:string|null=null){
 const {data:property}=await db.from('properties').select('id').eq('id',propertyId).eq('workspace_id',workspaceId).maybeSingle();if(!property)throw new HttpError(400,'Select a property in this workspace');
 if(contactId){const {data:contact}=await db.from('contacts').select('id').eq('id',contactId).eq('workspace_id',workspaceId).maybeSingle();if(!contact)throw new HttpError(400,'Select a vendor contact in this workspace');}
}
export function portfolioError(error:{message:string;code?:string}|null){
 if(!error)return;
 if(error.message.includes('PORTFOLIO_CONFLICT:'))throw new HttpError(409,error.message.split('PORTFOLIO_CONFLICT:')[1].trim().slice(0,300));
 if(error.message.includes('PORTFOLIO:'))throw new HttpError(400,error.message.split('PORTFOLIO:')[1].trim().slice(0,300));
 if(error.code==='23505')throw new HttpError(409,'This renewal already has a next record. Refresh the tracker to view it.');
 throw new HttpError(400,'The tracker record could not be saved. Check the property, dates, and amounts.');
}
