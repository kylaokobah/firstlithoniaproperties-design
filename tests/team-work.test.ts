import test from 'node:test';
import assert from 'node:assert/strict';
import {checkpointSchedule,initialTeamTasks,planDay,shiftDay,threeMonthEnd,trainingSchedule} from '../lib/team-plan';
import {checkpointValues,memberValues,sessionValues,taskImageValues,taskValues,teamVersion} from '../lib/team-values';
import {taskStatuses} from '../lib/team-types';
const id='11111111-1111-4111-8111-111111111111';
test('three calendar month schedule uses twelve weekly checkpoints plus the final readiness review',()=>{
 const rows=checkpointSchedule('2026-12-23');assert.equal(rows.length,13);assert.equal(rows[0].scheduled_date,'2026-12-30');assert.equal(rows[11].scheduled_date,'2027-03-17');assert.equal(rows[12].scheduled_date,'2027-03-23');assert.match(rows[12].title,/readiness/);assert.equal(new Set(rows.map(r=>r.scheduled_date)).size,13);
 for(let n=1;n<12;n++)assert.equal(rows[n].scheduled_date,shiftDay(rows[n-1].scheduled_date,7));
});
test('month ends and DST preserve valid local business dates, including longer reschedules',()=>{
 assert.equal(threeMonthEnd('2026-11-30'),'2027-02-28');assert.equal(threeMonthEnd('2027-01-31'),'2027-04-30');assert.equal(shiftDay('2027-03-13',1),'2027-03-14');assert.equal(checkpointSchedule('2027-07-01').length,14);
 for(const start of ['2027-01-31','2027-07-01','2026-12-23']){const dates=checkpointSchedule(start).map(x=>x.scheduled_date);assert.equal(dates.at(-1),threeMonthEnd(start));assert.ok(dates.every(x=>x>start&&x<=threeMonthEnd(start)));}
 for(const value of ['2026-02-30','2026-1-01','bad'])assert.throws(()=>planDay(value));
});
test('virtual onboarding completes sessions one through five within two weeks and starts session six in week three',()=>{
 const start='2027-01-28',sessions=trainingSchedule(start);
 assert.deepEqual(sessions.map(s=>s.scheduled_date),['2027-01-28','2027-01-29','2027-02-01','2027-02-04','2027-02-08','2027-02-11','2027-02-15','2027-02-22']);
 assert.ok(sessions.slice(0,5).every(s=>s.scheduled_date>=start&&s.scheduled_date<shiftDay(start,14)));
 assert.equal(sessions[5].scheduled_date,shiftDay(start,14));
 assert.equal(sessions[6].scheduled_date,shiftDay(sessions[5].scheduled_date,4));
 assert.equal(sessions[7].scheduled_date,shiftDay(sessions[6].scheduled_date,7));
 assert.match(sessions[0].title,/Virtual/);
 assert.match(sessions[3].objectives,/Approved cleaners and inspectors carry out the on-site work/);
 assert.match(sessions[7].objectives,/remotely/);
 assert.match(sessions[5].objectives,/any unresolved coverage gap/);
 assert.equal(threeMonthEnd(start),'2027-04-28');
 const checkpoints=checkpointSchedule(start);
 assert.equal(checkpoints[0].scheduled_date,'2027-02-04');
 assert.equal(checkpoints.at(-1)?.scheduled_date,'2027-04-28');
});
test('starter board includes requested work with platform publication gates and a fixed Weslock launch',()=>{
 const tasks=initialTeamTasks('2027-01-28');assert.equal(tasks.length,13);assert.equal(new Set(tasks.map(x=>x.key)).size,tasks.length);
 for(const key of ['upwork','lawton-vrbo-room-1','lawton-vrbo-room-2','lawton-vrbo-room-3','vrbo-messages','airbnb-cohost','vrbo-access','weslock-listing','weslock-cleaner','property-phone','piedmont-zillow'])assert.ok(tasks.some(x=>x.key===key));
 assert.equal(tasks.find(x=>x.key==='weslock-listing')?.due_date,'2027-01-03');assert.ok(tasks.filter(x=>x.key.startsWith('lawton-vrbo-room-')).every(x=>x.status==='stuck'));assert.equal(tasks.find(x=>x.key==='piedmont-zillow')?.status,'stuck');assert.match(tasks.find(x=>x.key==='piedmont-zillow')!.description,/does not accept short-term/);
 assert.equal(tasks.find(x=>x.key==='weslock-listing')?.assigned_to,'owner');assert.equal(tasks.find(x=>x.key==='weslock-cleaner')?.assigned_to,'owner');assert.equal(tasks.find(x=>x.key==='property-phone')?.due_date,'2027-01-27');assert.equal(tasks.find(x=>x.key==='upwork')?.due_date,'2027-01-27');
 const revised=checkpointSchedule('2027-01-28');assert.equal(revised.length,13);assert.equal(revised[0].scheduled_date,'2027-02-04');assert.equal(revised.at(-2)?.scheduled_date,'2027-04-22');assert.equal(revised.at(-1)?.scheduled_date,'2027-04-28');
 const sessions=trainingSchedule('2026-12-23');assert.equal(sessions.length,8);assert.match(sessions[0].objectives,/insurance status immediately/);
});
test('task inputs allow exact statuses, optional property and explicit owner or teammate assignment',()=>{
 for(const status of taskStatuses)assert.equal(taskValues({title:'Prepare listing',status}).status,status);
 assert.equal(taskValues({title:'Task',assigned_to:id,property_id:id}).assigned_to,id);assert.equal(taskValues({title:'Task'}).property_id,null);
 assert.throws(()=>taskValues({title:'Task',status:'completed'}));assert.throws(()=>taskValues({title:'Task',assigned_to:'Some name'}));assert.throws(()=>taskValues({title:'Task',workspace_id:id}));assert.throws(()=>taskValues({title:'Task',description:'a'.repeat(6001)}));assert.throws(()=>taskValues({title:'Task',due_date:'2026-02-30'}));
});
test('optimistic version checks reject absent, fractional and malformed versions',()=>{assert.equal(teamVersion(3),3);for(const v of [undefined,null,'3',0,-1,1.5,true])assert.throws(()=>teamVersion(v));});
test('membership fields cannot promote users or silently replace their approved email',()=>{
 assert.equal(memberValues({name:'Coordinator',email:'New@Example.com'}).email,'new@example.com');
 const existing={name:'Coordinator',email:'new@example.com',active:true};assert.equal(memberValues({active:false},existing).active,false);
 for(const patch of [{email:'other@example.com'},{user_id:id},{role:'owner'},{active:'false'}])assert.throws(()=>memberValues(patch,existing));
});
const checkpoint={title:'Review',scheduled_date:'2026-12-30',focus:'Demonstrate daily review',score:null,assessment_notes:'',next_actions:'',result:'pending',evidence:'',coordinator_notes:''};
test('coordinators can supply evidence but cannot grade themselves or edit owner assessment fields',()=>{
 assert.equal(checkpointValues({evidence:'Supervised calendar reconciliation',version:1},checkpoint,false).evidence,'Supervised calendar reconciliation');
 for(const input of [{score:5},{result:'complete'},{assessment_notes:'Passed'},{next_actions:'None'},{scheduled_date:'2027-01-01'}])assert.throws(()=>checkpointValues(input,checkpoint,false),/Only the owner/);
});
test('assessment completion requires a score and notes, while support requires a concrete follow-up',()=>{
 assert.throws(()=>checkpointValues({result:'on_track'},checkpoint,true),/score and notes/);assert.throws(()=>checkpointValues({result:'needs_support',score:2,assessment_notes:'Needs help'},checkpoint,true),/support and next/);
 assert.equal(checkpointValues({result:'on_track',score:4,assessment_notes:'Accurate reconciliation with minor correction'},checkpoint,true).score,4);
 assert.throws(()=>checkpointValues({score:6},checkpoint,true));assert.throws(()=>checkpointValues({workspace_id:id},checkpoint,true));
});
test('coordinator training updates preserve owner objectives and dates',()=>{
 const s={title:'Kickoff',scheduled_date:'2026-12-23',objectives:'Access review',evidence:'',status:'pending'};assert.equal(sessionValues({status:'done',evidence:'Demonstrated'},s,false).objectives,'Access review');assert.throws(()=>sessionValues({scheduled_date:'2027-01-01'},s,false),/unsupported/);
});
test('task images reject executable formats, path traversal, mismatched extensions and oversized bodies',()=>{
 assert.equal(taskImageValues({name:'entry.png',mime_type:'image/png',size:128}).size,128);
 for(const image of [{name:'script.svg',mime_type:'image/svg+xml',size:100},{name:'../entry.png',mime_type:'image/png',size:100},{name:'entry.jpg',mime_type:'image/png',size:100},{name:'entry.webp',mime_type:'image/webp',size:5242881},{name:'entry.png',mime_type:'image/png',size:0}])assert.throws(()=>taskImageValues(image));
});
