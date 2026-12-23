import 'server-only';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {authenticate,authorizeOwner} from './db';
import {getDataPool} from './postgres';
import {HttpError,day,uuid} from './http';
import {coordinatorFor} from './team-membership';
import {accountSetupLink,revokeAccountAccess} from './account-provisioning';
import {checkpointSchedule,initialTeamTasks,threeMonthEnd,trainingSchedule} from '@/lib/team-plan';
import {checkpointValues,memberValues,sessionValues,taskValues,teamOnly,teamVersion} from '@/lib/team-values';
import type {TeamCheckpoint,TeamData,TeamMember,TeamPlan,TeamTask,TrainingSession} from '@/lib/team-types';
export type TeamPrincipal={role:'owner'|'coordinator';workspaceId:string;userId:string;email:string;name?:string;memberId?:string};
type Input=Record<string,unknown>;
const taskFields='id,title,description,property_id,assigned_to,status,due_date,version,created_at,updated_at';
const memberFields='id,name,email,active,user_id,created_at,version';
const planFields='id,start_date,end_date,version,created_at,updated_at';
const sessionFields='id,plan_id,sequence,title,scheduled_date,objectives,evidence,status,version,updated_at';
const checkpointFields='id,plan_id,week_number,title,scheduled_date,focus,evidence,coordinator_notes,score,assessment_notes,next_actions,result,assessed_at,version,updated_at';
export async function teamPrincipal(req:Request):Promise<TeamPrincipal>{
 const identity=await authenticate(req),owner=process.env.COHOST_OWNER_EMAIL?.trim().toLowerCase();
 if(!owner)throw new HttpError(503,'The owner account is not configured.');
 if(identity.email===owner){const p=await authorizeOwner(identity);return {...p,role:'owner',email:identity.email};}
 const p=await coordinatorFor(identity);if(!p)throw new HttpError(403,'Ask the owner to approve your coordinator account.');return p;
}
export function requireTeamOwner(p:TeamPrincipal){if(p.role!=='owner')throw new HttpError(403,'Only the owner can manage team access, schedules and assessments.');}
export function teamError(error:unknown):never {
 if(error instanceof HttpError)throw error;
 const e=error as {code?:string;message?:string};
 if(e.code==='23505')throw new HttpError(409,'This teammate or setup already exists. Refresh the team workspace.');
 if(e.code==='42P01'||e.code==='42703')throw new HttpError(503,'Apply the team workspace database migration to finish setup.');
 if(e.message?.includes('TEAM:'))throw new HttpError(400,e.message.split('TEAM:')[1].trim().slice(0,250));
 throw new HttpError(500,'The team change could not be saved. Refresh and try again.');
}
async function transaction<T>(fn:(client:PoolClient)=>Promise<T>):Promise<T>{const c=await getDataPool().connect();try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK').catch(()=>{});return teamError(e);}finally{c.release();}}
function requiredRow<T>(rows:T[],label:string):T{if(!rows[0])throw new HttpError(404,label+' not found.');return rows[0];}
function changedRow<T>(rows:T[]):T{if(!rows[0])throw new HttpError(409,'This record changed. Refresh before saving your changes.');return rows[0];}
async function current<T>(c:PoolClient,table:string,p:TeamPrincipal,id:string){uuid(id);return requiredRow((await c.query<T & Record<string,unknown>>(`select * from public.${table} where id=$1 and workspace_id=$2 for update`,[id,p.workspaceId])).rows,'Team record');}
export async function teamData(p:TeamPrincipal):Promise<TeamData>{
 try{
  const pool=getDataPool();const results=await Promise.all([
   pool.query<TeamTask>(`select ${taskFields} from public.team_tasks where workspace_id=$1 order by due_date nulls last,created_at,id limit 2001`,[p.workspaceId]),
   pool.query<TeamMember>(`select ${memberFields} from public.team_members where workspace_id=$1 order by name,id limit 101`,[p.workspaceId]),
   pool.query<{id:string;name:string}>('select id,name from public.properties where workspace_id=$1 order by name,id',[p.workspaceId]),
   pool.query<TeamPlan>(`select ${planFields} from public.team_plans where workspace_id=$1`,[p.workspaceId]),
   pool.query<TrainingSession>(`select ${sessionFields} from public.team_training_sessions where workspace_id=$1 order by sequence,id`,[p.workspaceId]),
   pool.query<TeamCheckpoint>(`select ${checkpointFields} from public.team_checkpoints where workspace_id=$1 order by week_number,id`,[p.workspaceId]),
   pool.query('select id,task_id,name,mime_type,size,status,created_at,uploaded_at from public.team_task_images where workspace_id=$1 and status=\'uploaded\' order by created_at,id limit 2001',[p.workspaceId]),
  ]);
  if(results[0].rows.length>2000||results[1].rows.length>100||results[6].rows.length>2000)throw new HttpError(503,'This team workspace needs pagination before more records can be shown.');
  return {role:p.role,tasks:results[0].rows,members:results[1].rows,properties:results[2].rows,plan:results[3].rows[0]??null,sessions:results[4].rows,checkpoints:results[5].rows,images:results[6].rows as TeamData['images']};
 }catch(e){return teamError(e);}
}
async function validateTaskParents(c:PoolClient,p:TeamPrincipal,v:ReturnType<typeof taskValues>){
 if(v.property_id&&!(await c.query('select id from public.properties where id=$1 and workspace_id=$2',[v.property_id,p.workspaceId])).rows.length)throw new HttpError(400,'Select a property belonging to this workspace.');
 if(!['owner','coordinator','unassigned'].includes(v.assigned_to)&&!(await c.query('select id from public.team_members where id=$1 and workspace_id=$2 and active=true for share',[v.assigned_to,p.workspaceId])).rows.length)throw new HttpError(400,'Select an active teammate.');
}
export async function createTeamTask(p:TeamPrincipal,input:Input){const v=taskValues(input);return transaction(async c=>{await validateTaskParents(c,p,v);return (await c.query<TeamTask>(`insert into public.team_tasks(workspace_id,title,description,property_id,assigned_to,status,due_date) values($1,$2,$3,$4,$5,$6,$7) returning ${taskFields}`,[p.workspaceId,v.title,v.description,v.property_id,v.assigned_to,v.status,v.due_date])).rows[0];});}
export async function updateTeamTask(p:TeamPrincipal,id:string,input:Input){const version=teamVersion(input.version);return transaction(async c=>{const old=await current<TeamTask>(c,'team_tasks',p,id),v=taskValues(input,old);await validateTaskParents(c,p,v);return changedRow((await c.query<TeamTask>(`update public.team_tasks set title=$1,description=$2,property_id=$3,assigned_to=$4,status=$5,due_date=$6 where id=$7 and workspace_id=$8 and version=$9 returning ${taskFields}`,[v.title,v.description,v.property_id,v.assigned_to,v.status,v.due_date,id,p.workspaceId,version])).rows);});}
export async function setupTeam(p:TeamPrincipal,input:Input){
 requireTeamOwner(p);teamOnly(input,['start_date']);const start=day(input.start_date??'2027-01-28');
 return transaction(async c=>{
  await c.query('select pg_advisory_xact_lock(hashtextextended($1,0))',['team-setup:'+p.workspaceId]);
  const existing=(await c.query<TeamPlan>(`select ${planFields} from public.team_plans where workspace_id=$1 for update`,[p.workspaceId])).rows[0];
  if(existing)return {plan:existing,created:false};
  const plan=(await c.query<TeamPlan>(`insert into public.team_plans(workspace_id,start_date,end_date) values($1,$2,$3) returning ${planFields}`,[p.workspaceId,start,threeMonthEnd(start)])).rows[0];
  for(const row of trainingSchedule(start))await c.query('insert into public.team_training_sessions(workspace_id,plan_id,sequence,title,scheduled_date,objectives) values($1,$2,$3,$4,$5,$6)',[p.workspaceId,plan.id,row.sequence,row.title,row.scheduled_date,row.objectives]);
  for(const row of checkpointSchedule(start))await c.query('insert into public.team_checkpoints(workspace_id,plan_id,week_number,title,scheduled_date,focus) values($1,$2,$3,$4,$5,$6)',[p.workspaceId,plan.id,row.week_number,row.title,row.scheduled_date,row.focus]);
  const properties=(await c.query<{id:string;name:string}>('select id,name from public.properties where workspace_id=$1',[p.workspaceId])).rows;
  for(const row of initialTeamTasks(start)){
   const matches=row.property_name?properties.filter(x=>x.name.toLowerCase()===row.property_name!.toLowerCase()):[];
   if(row.property_name&&matches.length!==1)throw new HttpError(409,'Match each starter task to exactly one Lawton, Weslock and Piedmont property before setup.');
   await c.query('insert into public.team_tasks(workspace_id,title,description,property_id,assigned_to,status,due_date,seed_key) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(workspace_id,seed_key) do nothing',[p.workspaceId,row.title,row.description,matches[0]?.id??null,row.assigned_to,row.status??'pending',row.due_date,row.key]);
  }
  return {plan,created:true};
 });
}
export async function updateTeamPlan(p:TeamPrincipal,input:Input){
 requireTeamOwner(p);teamOnly(input,['start_date','version']);const start=day(input.start_date),version=teamVersion(input.version);
 return transaction(async c=>{
  const old=requiredRow((await c.query<TeamPlan>('select * from public.team_plans where workspace_id=$1 for update',[p.workspaceId])).rows,'Onboarding plan');
  const schedule=checkpointSchedule(start);
  const obsolete=(await c.query<TeamCheckpoint>('select * from public.team_checkpoints where plan_id=$1 and workspace_id=$2 and week_number>$3 for update',[old.id,p.workspaceId,schedule.length])).rows;
  if(obsolete.some(row=>row.assessed_at||row.result!=='pending'||row.score!==null||row.evidence.trim()||row.coordinator_notes.trim()||row.assessment_notes.trim()||row.next_actions.trim()))throw new HttpError(409,'This shorter schedule would remove a checkpoint with recorded evidence or an assessment. Keep the current start date or choose a date that preserves all recorded checkpoints.');
  if(obsolete.length)await c.query('delete from public.team_checkpoints where plan_id=$1 and workspace_id=$2 and week_number>$3',[old.id,p.workspaceId,schedule.length]);
  const plan=changedRow((await c.query<TeamPlan>(`update public.team_plans set start_date=$1,end_date=$2 where id=$3 and workspace_id=$4 and version=$5 returning ${planFields}`,[start,threeMonthEnd(start),old.id,p.workspaceId,version])).rows);
  for(const s of trainingSchedule(start))await c.query("update public.team_training_sessions set scheduled_date=$1 where plan_id=$2 and workspace_id=$3 and sequence=$4 and status<>'done'",[s.scheduled_date,old.id,p.workspaceId,s.sequence]);
  for(const cp of schedule)await c.query("insert into public.team_checkpoints(workspace_id,plan_id,week_number,title,scheduled_date,focus) values($1,$2,$3,$4,$5,$6) on conflict(plan_id,week_number) do update set scheduled_date=excluded.scheduled_date where team_checkpoints.assessed_at is null and team_checkpoints.result='pending'",[p.workspaceId,old.id,cp.week_number,cp.title,cp.scheduled_date,cp.focus]);
  // Completed assessments and their original dates are historical evidence and are never reset.
  return plan;
 });
}
export async function updateTrainingSession(p:TeamPrincipal,id:string,input:Input){const version=teamVersion(input.version);return transaction(async c=>{const old=await current<TrainingSession>(c,'team_training_sessions',p,id),v=sessionValues(input,old,p.role==='owner');return changedRow((await c.query<TrainingSession>(`update public.team_training_sessions set title=$1,scheduled_date=$2,objectives=$3,evidence=$4,status=$5 where id=$6 and workspace_id=$7 and version=$8 returning ${sessionFields}`,[v.title,v.scheduled_date,v.objectives,v.evidence,v.status,id,p.workspaceId,version])).rows);});}
export async function updateCheckpoint(p:TeamPrincipal,id:string,input:Input){const version=teamVersion(input.version);return transaction(async c=>{const old=await current<TeamCheckpoint>(c,'team_checkpoints',p,id),v=checkpointValues(input,old,p.role==='owner'),assessing=p.role==='owner'&&['score','assessment_notes','next_actions','result'].some(k=>Object.hasOwn(input,k));return changedRow((await c.query<TeamCheckpoint>(`update public.team_checkpoints set title=$1,scheduled_date=$2,focus=$3,evidence=$4,coordinator_notes=$5,score=$6,assessment_notes=$7,next_actions=$8,result=$9,assessed_at=case when $10::boolean then clock_timestamp() else assessed_at end,assessed_by=case when $10::boolean then $11::uuid else assessed_by end where id=$12 and workspace_id=$13 and version=$14 returning ${checkpointFields}`,[v.title,v.scheduled_date,v.focus,v.evidence,v.coordinator_notes,v.score,v.assessment_notes,v.next_actions,v.result,assessing,p.userId,id,p.workspaceId,version])).rows);});}
export async function teamMemberSetup(p:TeamPrincipal,id:string){
 requireTeamOwner(p);uuid(id);const member=requiredRow((await getDataPool().query<TeamMember>('select * from public.team_members where id=$1 and workspace_id=$2',[id,p.workspaceId])).rows,'Coordinator');
 if(!member.active)throw new HttpError(409,'Activate this coordinator before creating a setup link.');
 const setup=await accountSetupLink({email:member.email,name:member.name,expectedUserId:member.user_id,memberId:member.id,workspaceId:p.workspaceId,membershipType:'coordinator'});
 const result=(await getDataPool().query<TeamMember>(`update public.team_members set user_id=$1 where id=$2 and workspace_id=$3 and email=$4 and active=true and (user_id is null or user_id=$1) returning ${memberFields}`,[setup.userId,member.id,p.workspaceId,setup.email])).rows[0];
 if(!result)throw new HttpError(409,'Coordinator approval changed. Refresh before creating another setup link.');
 return {member:result,setupLink:{email:setup.email,url:setup.url,expiresIn:setup.expiresIn}};
}
export async function createTeamMember(p:TeamPrincipal,input:Input){requireTeamOwner(p);const v=memberValues(input);if(v.email===process.env.COHOST_OWNER_EMAIL?.trim().toLowerCase())throw new HttpError(400,'The owner already has access. Use the coordinator’s own email.');const member=await transaction(async c=>(await c.query<TeamMember>(`insert into public.team_members(workspace_id,name,email) values($1,$2,$3) returning ${memberFields}`,[p.workspaceId,v.name,v.email])).rows[0]);return teamMemberSetup(p,member.id);}
export async function updateTeamMember(p:TeamPrincipal,id:string,input:Input){
 requireTeamOwner(p);const version=teamVersion(input.version);const member=await transaction(async c=>{const old=await current<TeamMember>(c,'team_members',p,id),v=memberValues(input,old);return changedRow((await c.query<TeamMember>(`update public.team_members set name=$1,active=$2 where id=$3 and workspace_id=$4 and version=$5 returning ${memberFields}`,[v.name,v.active,id,p.workspaceId,version])).rows);});
 if(!member.active&&member.user_id)await revokeAccountAccess(member.user_id);
 return member;
}
