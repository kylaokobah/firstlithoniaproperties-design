import test from 'node:test';
import assert from 'node:assert/strict';
import {dbError,HttpError} from '../lib/server/http';
test('stale calendar rejection gives the operator an actionable refresh response',()=>{
 assert.throws(()=>dbError({message:'STALE_CALENDAR: Refresh before booking'}),(error:unknown)=>error instanceof HttpError&&error.status===409&&/Refresh the connected calendars/.test(error.message)&&/Owner blocks/.test(error.message));
});
