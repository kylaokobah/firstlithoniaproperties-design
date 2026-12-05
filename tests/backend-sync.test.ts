import test from 'node:test';
import assert from 'node:assert/strict';
import type {DatabaseClient} from '../lib/server/postgres';
import type {Feed} from '../lib/server/types';
import {syncFeed} from '../lib/server/sync';
const feed:Feed={id:'f1',workspace_id:'w1',property_id:'p1',unit_id:null,channel:'airbnb',label:'Test listing',url:'https://www.airbnb.com/calendar/ical/test.ics?s=private',export_token:'private-export-token',enabled:true,last_success_at:null,last_attempt_at:null,error:null};
const calendar='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:remote1\r\nDTSTART;VALUE=DATE:20261119\r\nDTEND;VALUE=DATE:20261122\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
test('sync requires a lease before download and uses the same lease for commit',async()=>{
 const calls:{name:string;args:Record<string,unknown>}[]=[];
 const db={rpc:async(name:string,args:Record<string,unknown>)=>{calls.push({name,args});return {data:name==='acquire_feed_sync'?true:1,error:null};}} as unknown as DatabaseClient;
 const original=globalThis.fetch;
 globalThis.fetch=async()=>{assert.equal(calls[0].name,'acquire_feed_sync');return new Response(calendar);};
 try{
  const result=await syncFeed(db,feed);assert.equal(result.ok,true);
  assert.deepEqual(calls.map(c=>c.name),['acquire_feed_sync','apply_feed_snapshot']);
  assert.equal(calls[0].args.p_url,feed.url);assert.equal(calls[0].args.p_lease,calls[1].args.p_lease);
 }finally{globalThis.fetch=original;}
});
test('parallel or changed-configuration sync skips without downloading or committing',async()=>{
 const calls:string[]=[];const db={rpc:async(name:string)=>{calls.push(name);return {data:false,error:null};}} as unknown as DatabaseClient;
 const original=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('Must not download without a lease');};
 try{const result=await syncFeed(db,feed);assert.equal('skipped' in result&&result.skipped,true);assert.deepEqual(calls,['acquire_feed_sync']);}finally{globalThis.fetch=original;}
});
test('malformed calendar fails the lease and never submits an empty success snapshot',async()=>{
 const calls:string[]=[];const db={rpc:async(name:string)=>{calls.push(name);return {data:true,error:null};}} as unknown as DatabaseClient;
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(calendar.replace('BEGIN:VEVENT','BEGIN:VEVENT '));
 try{const result=await syncFeed(db,feed);assert.equal(result.ok,false);assert.deepEqual(calls,['acquire_feed_sync','fail_feed_sync']);}finally{globalThis.fetch=original;}
});
