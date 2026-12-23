import {taskStatuses} from './team-types';
import type {TaskStatus} from './team-types';
import {HttpError,day,optionalUuid,text,uuid} from './server/http';
type Input=Record<string,unknown>;
export function teamOnly(input:Input,keys:string[]){if(Object.keys(input).some(k=>!keys.includes(k)))throw new HttpError(400,'This form contains an unsupported field.');}
export function teamVersion(value:unknown){if(!Number.isInteger(value)||Number(value)<1)throw new HttpError(400,'Refresh this record before saving.');return Number(value);}
export function taskValues(input:Input,existing?:Input){
 teamOnly(input,['title','description','property_id','assigned_to','status','due_date','version']);
 const v={...existing,...input},assigned=text(v.assigned_to??'unassigned','assignee',40,true);
 if(!['owner','coordinator','unassigned'].includes(assigned))uuid(assigned,'teammate');
 if(!taskStatuses.includes((v.status??'pending') as TaskStatus))throw new HttpError(400,'Select a valid task status.');
 return {title:text(v.title,'task title',200,true),description:text(v.description??'','description',6000),property_id:optionalUuid(v.property_id,'property'),assigned_to:assigned,status:(v.status??'pending') as TaskStatus,due_date:v.due_date==null||v.due_date===''?null:day(v.due_date)};
}
export function memberValues(input:Input,existing?:Input){
 teamOnly(input,existing?['name','active','version']:['name','email']);
 const v={...existing,...input},email=text(v.email,'email',254,true).toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new HttpError(400,'Enter a valid coordinator email.');
 if(v.active!==undefined&&typeof v.active!=='boolean')throw new HttpError(400,'Choose an explicit access setting.');
 return {name:text(v.name,'name',150,true),email,active:v.active!==false};
}
export function sessionValues(input:Input,existing:Input,owner:boolean){
 teamOnly(input,owner?['title','scheduled_date','objectives','evidence','status','version']:['evidence','status','version']);
 const v={...existing,...input};
 if(!['pending','working_on_it','done'].includes(String(v.status)))throw new HttpError(400,'Select a valid training status.');
 return {title:text(v.title,'session title',200,true),scheduled_date:day(v.scheduled_date),objectives:text(v.objectives,'learning objectives',4000),evidence:text(v.evidence??'','learning evidence',4000),status:String(v.status)};
}
export function checkpointValues(input:Input,existing:Input,owner:boolean){
 const assessment=['title','scheduled_date','focus','score','assessment_notes','next_actions','result'];
 if(!owner&&assessment.some(k=>Object.hasOwn(input,k)))throw new HttpError(403,'Only the owner may schedule or assess a checkpoint.');
 teamOnly(input,[...assessment,'evidence','coordinator_notes','version']);const v={...existing,...input};
 if(!['pending','on_track','needs_support','complete'].includes(String(v.result)))throw new HttpError(400,'Select a valid assessment result.');
 const score=v.score==null||v.score===''?null:Number(v.score);
 if(score!==null&&(!Number.isInteger(score)||score<1||score>5))throw new HttpError(400,'Use a score from 1 to 5.');
 const notes=text(v.assessment_notes??'','assessment notes',4000),next=text(v.next_actions??'','next actions',4000);
 if(v.result!=='pending'&&(score===null||!notes))throw new HttpError(400,'Add an assessment score and notes before completing this review.');
 if(v.result==='needs_support'&&!next)throw new HttpError(400,'Record the support and next actions for this checkpoint.');
 return {title:text(v.title,'checkpoint title',200,true),scheduled_date:day(v.scheduled_date),focus:text(v.focus,'checkpoint focus',4000),score,assessment_notes:notes,next_actions:next,result:String(v.result),evidence:text(v.evidence??'','evidence',4000),coordinator_notes:text(v.coordinator_notes??'','coordinator notes',4000)};
}
export const MAX_TASK_IMAGE_SIZE=5*1024*1024;
export function taskImageValues(input:Input){
 teamOnly(input,['name','mime_type','size']);const name=text(input.name,'image filename',180,true),mime=text(input.mime_type,'image type',30,true),size=input.size;
 const ext:Record<string,RegExp>={'image/jpeg':/\.jpe?g$/i,'image/png':/\.png$/i,'image/webp':/\.webp$/i};
 if(!ext[mime]?.test(name)||/[\x00-\x1f/\\]/.test(name)||!Number.isInteger(size)||Number(size)<1||Number(size)>MAX_TASK_IMAGE_SIZE)throw new HttpError(400,'Choose a JPEG, PNG or WebP image up to 5 MB.');
 return {name,mime_type:mime,size:Number(size)};
}
