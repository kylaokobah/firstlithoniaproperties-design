import 'server-only';
import {randomUUID} from 'node:crypto';
import {getDataPool} from './postgres';
import {HttpError,uuid} from './http';
import {inspectionBlob} from './inspection-blob';
import {taskImageValues} from '@/lib/team-values';
import type {TeamPrincipal} from './team';
type StoredImage={id:string;task_id:string;workspace_id:string;object_path:string;name:string;mime_type:string;size:number;status:string;uploaded_by:string;created_at:string;uploaded_at:string|null};
const fields='id,task_id,name,mime_type,size,status,created_at,uploaded_at';
async function imageFor(p:TeamPrincipal,taskId:string,id:string){uuid(taskId);uuid(id);const image=(await getDataPool().query<StoredImage>('select i.* from public.team_task_images i join public.team_tasks t on t.id=i.task_id and t.workspace_id=i.workspace_id where i.id=$1 and i.task_id=$2 and i.workspace_id=$3',[id,taskId,p.workspaceId])).rows[0];if(!image)throw new HttpError(404,'Task image not found.');return image;}
export async function reserveTaskImage(p:TeamPrincipal,taskId:string,input:Record<string,unknown>){
 uuid(taskId);const v=taskImageValues(input),id=randomUUID(),extension=v.mime_type==='image/jpeg'?'jpg':v.mime_type==='image/png'?'png':'webp';
 const c=await getDataPool().connect();let image:StoredImage;
 try{await c.query('BEGIN');const task=(await c.query('select id from public.team_tasks where id=$1 and workspace_id=$2 for update',[taskId,p.workspaceId])).rows[0];if(!task)throw new HttpError(404,'Task not found.');
  const count=(await c.query<{count:number}>("select count(*)::int count from public.team_task_images where task_id=$1 and workspace_id=$2 and (status='uploaded' or created_at>clock_timestamp()-interval '15 minutes')",[taskId,p.workspaceId])).rows[0].count;
  if(count>=10)throw new HttpError(409,'This task already has 10 images or pending uploads. Wait for expired uploads before trying again.');
  image=(await c.query<StoredImage>('insert into public.team_task_images(id,workspace_id,task_id,name,mime_type,size,object_path,uploaded_by) values($1,$2,$3,$4,$5,$6,$7,$8) returning *',[id,p.workspaceId,taskId,v.name,v.mime_type,v.size,`team/${p.workspaceId}/${taskId}/${id}/image.${extension}`,p.userId])).rows[0];await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
 try{const url=await inspectionBlob.uploadUrl(image.object_path,image.mime_type,image.size);return {image_id:id,upload_url:url,method:'PUT',headers:{'Content-Type':image.mime_type}};}catch{throw new HttpError(503,'Private image storage is not ready. Try the task image upload again later.');}
}
export async function completeTaskImage(p:TeamPrincipal,taskId:string,id:string){
 const image=await imageFor(p,taskId,id);if(image.uploaded_by!==p.userId)throw new HttpError(403,'Only the teammate who uploaded this image can complete it.');
 if(image.status!=='uploaded'){
  if(Date.now()-Date.parse(image.created_at)>15*60_000)throw new HttpError(409,'This image upload expired. Start a new upload.');
  await inspectionBlob.verify(image);
 }
 const row=(await getDataPool().query(`update public.team_task_images set status='uploaded',uploaded_at=coalesce(uploaded_at,clock_timestamp()) where id=$1 and task_id=$2 and workspace_id=$3 and uploaded_by=$4 returning ${fields}`,[id,taskId,p.workspaceId,p.userId])).rows[0];
 if(!row)throw new HttpError(409,'This image upload changed. Refresh the task.');return row;
}
export async function downloadTaskImage(p:TeamPrincipal,taskId:string,id:string){const image=await imageFor(p,taskId,id);if(image.status!=='uploaded')throw new HttpError(404,'Completed task image not found.');const response=await inspectionBlob.download(image);response.headers.set('Content-Disposition','inline');response.headers.set('Referrer-Policy','no-referrer');return response;}
