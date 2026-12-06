import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseClient } from "../lib/server/postgres-query";
import { createCommunicationScheduleHandler,prepareDueCommunicationDrafts } from "../lib/server/communication-schedule";
function dispatch(overrides:Record<string,string>={}){return new Request("https://private-function.invalid",{method:"POST",headers:{"ce-specversion":"1.0","ce-id":"schx_test","ce-type":"com.vercel.schedule.v1beta","ce-source":"/schedule/default/communication-drafts","ce-vssscheduleid":"sch_test","ce-vssscheduledat":"2026-12-06T15:00:00.000Z","ce-vssschedulename":"communication-drafts","ce-vssnamespace":"default","ce-vssschedulesource":"static","ce-vssexpression":"0 * * * *",...overrides}});}
test("scheduled communication drafts bind active workspaces and never call a mail or AI service",async()=>{
 const calls:{sql:string;values:unknown[]}[]=[];const db=new DatabaseClient(async(sql,values)=>{calls.push({sql,values});return {rows:calls.length===1?[{workspace_id:"one",cadence:{active:true}},{workspace_id:"two",cadence:{active:false}}]:[{data:{prepared_count:3}}]};});
 assert.deepEqual(await prepareDueCommunicationDrafts(db),{workspaces:1,prepared:3});assert.equal(calls.length,2);assert.deepEqual(calls[1].values,["one","prepare","{}"]);
});
test("communication schedule rejects malformed metadata and skips Preview before database work",async()=>{
 let calls=0;const handler=createCommunicationScheduleHandler({run:async()=>{calls++;return{workspaces:1,prepared:0};},environment:()=>"preview"});
 assert.equal((await handler(new Request("https://private-function.invalid",{method:"POST"}))).status,400);
 await handler(dispatch());assert.equal(calls,0);
 await assert.rejects(createCommunicationScheduleHandler({run:async()=>{calls++;return{workspaces:1,prepared:0};},environment:()=>"production"})(dispatch({"ce-vssschedulename":"other-job"})),/Unexpected/);assert.equal(calls,0);
});
