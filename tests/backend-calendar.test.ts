import test from 'node:test';
import assert from 'node:assert/strict';
import {availabilityIcs,findConflicts,overlaps,parseCalendar,validateFeedUrl} from '../lib/server/calendar';
import type {Reservation} from '../lib/server/types';
const booking=(patch:Partial<Reservation>={}):Reservation=>({id:'r1',workspace_id:'w1',property_id:'p1',unit_id:null,guest_name:'Private guest',check_in:'2026-11-19',check_out:'2026-11-22',channel:'direct',status:'confirmed',notes:'PRIVATE ACCESS CODE',feed_id:null,...patch});
const ics=(event:string)=>`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\n${event}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
test('whole-home booking blocks every room and room blocks whole-home',()=>{
 assert.equal(overlaps(booking(),booking({unit_id:'room1'})),true);
 assert.equal(overlaps(booking({unit_id:'room1'}),booking()),true);
 assert.equal(overlaps(booking({unit_id:'room1'}),booking({unit_id:'room2'})),false);
 assert.equal(overlaps(booking({unit_id:'room1'}),booking({unit_id:'room1'})),true);
});
test('checkout date is exclusive, cancellation and different properties do not block',()=>{
 assert.equal(overlaps(booking(),booking({check_in:'2026-11-22',check_out:'2026-11-25'})),false);
 assert.equal(overlaps(booking(),booking({status:'cancelled'})),false);
 assert.equal(overlaps(booking(),booking({property_id:'p2'})),false);
});
test('conflicts retain overlapping imported reservations instead of hiding one',()=>{
 const rows=[booking(),booking({id:'r2',channel:'airbnb',unit_id:'room1'}),booking({id:'r3',property_id:'p2'})];
 const conflicts=findConflicts(rows);assert.equal(conflicts.length,1);assert.equal(conflicts[0].reservation_id,'r1');assert.equal(conflicts[0].other_reservation_id,'r2');
});
test('calendar parser supports unfolded all-day entries and explicit cancellation',()=>{
 const parsed=parseCalendar(ics('UID:channel-\r\n event\\,1\r\nDTSTART;VALUE=DATE:20261119\r\nDTEND;VALUE=DATE:20261122\r\nSTATUS:CANCELLED'));
 assert.deepEqual(parsed,[{uid:'channel-event,1',start:'2026-11-19',end:'2026-11-22',cancelled:true}]);
});
test('calendar parsing fails closed on unsupported recurrence, timed entries, partial calendars or duplicate UIDs',()=>{
 assert.throws(()=>parseCalendar(ics('UID:a\r\nDTSTART:20261119T120000Z\r\nDTEND:20261122T120000Z')),/timed event/);
 assert.throws(()=>parseCalendar(ics('UID:a\r\nDTSTART;VALUE=DATE:20261119\r\nDTEND;VALUE=DATE:20261122\r\nRRULE:FREQ=DAILY')),/recurring/);
 assert.throws(()=>parseCalendar('BEGIN:VCALENDAR\n'),/incomplete/);
 const duplicate=ics('UID:a\r\nDTSTART;VALUE=DATE:20261119\r\nDTEND;VALUE=DATE:20261122');
 assert.throws(()=>parseCalendar(duplicate.replace('END:VCALENDAR','BEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20261123\r\nDTEND;VALUE=DATE:20261124\r\nEND:VEVENT\r\nEND:VCALENDAR')),/duplicate event IDs/);
 assert.throws(()=>parseCalendar(ics('UID:a\r\nDTSTART;VALUE=DATE:20260230\r\nDTEND;VALUE=DATE:20260302')),/invalid date/);
});
test('calendar download URLs reject arbitrary hosts, look-alikes, redirects and user credentials',()=>{
 assert.equal(validateFeedUrl('https://www.airbnb.com/calendar/ical/listing.ics?s=secret','airbnb'),'https://www.airbnb.com/calendar/ical/listing.ics?s=secret');
 assert.equal(validateFeedUrl('https://www.vrbo.com/icalendar/listing.ics','vrbo'),'https://www.vrbo.com/icalendar/listing.ics');
 for(const url of ['http://www.airbnb.com/calendar/ical/a','https://www.airbnb.com.evil.test/calendar/ical/a','https://127.0.0.1/calendar/ical/a','https://name:pass@www.airbnb.com/calendar/ical/a','https://www.airbnb.com/redirect'])assert.throws(()=>validateFeedUrl(url,'airbnb'));
});
test('availability exports contain no guest, notes or own-listing echoes; room feeds respect inventory',()=>{
 const rows=[booking(),booking({id:'r2',unit_id:'room2'}),booking({id:'r3',unit_id:'room1',channel:'airbnb',feed_id:'destination'}),booking({id:'r4',unit_id:'room1',channel:'vrbo'})];
 const out=availabilityIcs(rows,{id:'destination',property_id:'p1',unit_id:'room1',channel:'airbnb'},new Date('2026-11-19T10:00:00Z'));
 assert.match(out,/cohost-r1@availability/);assert.match(out,/cohost-r4@availability/);
 assert.doesNotMatch(out,/cohost-r2@|cohost-r3@|Private guest|PRIVATE ACCESS CODE/);
 assert.match(out,/DTEND;VALUE=DATE:20261122/);assert.match(out,/SUMMARY:Unavailable/);
});
test('CoHost-owned UIDs are not re-imported when channels preserve identifiers',()=>{
 assert.deepEqual(parseCalendar(availabilityIcs([booking()],{id:'destination',property_id:'p1',unit_id:null,channel:'airbnb'})),[]);
});

test('sibling Airbnb listings share blocks even though the channel is the same',()=>{
 const out=availabilityIcs([booking({channel:'airbnb',feed_id:'whole-home-listing'})],{id:'room-listing',property_id:'p1',unit_id:'room1',channel:'airbnb'});
 assert.match(out,/cohost-r1@availability/);
});


test('component/property names are case insensitive and lower-case events cannot disappear',()=>{
 const lower=ics('uid:remote-lower\r\ndtstart;value=date:20261119\r\ndtend;value=date:20261122\r\nstatus:cancelled').replace(/BEGIN/g,'begin').replace(/END/g,'end').replace(/VCALENDAR/g,'vcalendar').replace(/VEVENT/g,'vevent').replace('VERSION','version');
 assert.deepEqual(parseCalendar(lower),[{uid:'remote-lower',start:'2026-11-19',end:'2026-11-22',cancelled:true}]);
});
test('malformed delimiters, trailing spaces and unsupported components fail the whole snapshot',()=>{
 const good=ics('UID:remote-1\r\nDTSTART;VALUE=DATE:20261119\r\nDTEND;VALUE=DATE:20261122');
 for(const [from,to] of [['BEGIN:VEVENT',' BEGIN:VEVENT'],['END:VEVENT',' END:VEVENT'],['BEGIN:VEVENT','BEGIN:VEVENT '],['END:VEVENT','END:VEVENT '],['BEGIN:VEVENT','BEGIN :VEVENT'],['BEGIN:VEVENT','BEGINX:VEVENT'],['END:VEVENT','END:VCALENDAR'],['BEGIN:VEVENT','BEGIN:VTODO'],['BEGIN:VCALENDAR','BEGIN:VCALENDAR '],['END:VCALENDAR','END:VCALENDAR ']])assert.throws(()=>parseCalendar(good.replace(from,to)),/calendar|calendar event/i);
 assert.throws(()=>parseCalendar(good+'SUMMARY:outside\r\n'),/outside|after/);
 assert.throws(()=>parseCalendar(good.replace('VERSION:2.0\r\n','')),/incomplete/);
});
test('balanced timezone and alarm components do not hide event fields',()=>{
 const withNested=ics('UID:remote-2\r\nDTSTART;VALUE=DATE:20261119\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Check in\r\nEND:VALARM\r\nDTEND;VALUE=DATE:20261122').replace('BEGIN:VEVENT','BEGIN:VTIMEZONE\r\nTZID:America/New_York\r\nBEGIN:STANDARD\r\nDTSTART:19701101T020000\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT');
 assert.equal(parseCalendar(withNested)[0].uid,'remote-2');
 assert.throws(()=>parseCalendar(withNested.replace('END:VALARM','END:STANDARD')),/mismatched/);
});
