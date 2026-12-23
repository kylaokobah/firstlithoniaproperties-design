import type { CalendarEvent, Reservation } from './types';
import { reservationBookingUrl } from '../reservation-operations';
export function overlaps(a:Pick<Reservation,'property_id'|'unit_id'|'check_in'|'check_out'|'status'>,b:Pick<Reservation,'property_id'|'unit_id'|'check_in'|'check_out'|'status'>){
 return a.status==='confirmed'&&b.status==='confirmed'&&a.property_id===b.property_id&&a.check_in<b.check_out&&a.check_out>b.check_in&&(a.unit_id===null||b.unit_id===null||a.unit_id===b.unit_id);
}
export function findConflicts(rows:Reservation[]){
 const active=rows.filter(r=>r.status==='confirmed').sort((a,b)=>a.check_in.localeCompare(b.check_in));const issues=[];
 for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length&&active[j].check_in<active[i].check_out;j++)if(overlaps(active[i],active[j]))issues.push({id:`${active[i].id}:${active[j].id}`,property_id:active[i].property_id,reservation_id:active[i].id,other_reservation_id:active[j].id,message:'Overlapping reservations need review. Contact the booking channels to resolve this conflict.',created_at:new Date().toISOString()});
 return issues;
}
export function validateFeedUrl(raw:string,channel:'airbnb'|'vrbo'){
 let url:URL;try{url=new URL(raw);}catch{throw new Error('Enter a valid calendar export URL');}
 const host=url.hostname.toLowerCase();
 // Exact host allowlist prevents SSRF, redirects and look-alike domains.
 const allowed=channel==='airbnb'?['www.airbnb.com','airbnb.com']:['www.vrbo.com','vrbo.com','www.homeaway.com','homeaway.com'];
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||!allowed.includes(host))throw new Error('Use the original HTTPS Airbnb or Vrbo calendar export URL. Short links and other hosts are not supported.');
 if(channel==='airbnb'&&!/^\/calendar\/ical\//.test(url.pathname))throw new Error('Copy the calendar export link from Airbnb listing availability settings.');
 if(channel==='vrbo'&&!/^\/icalendar\//.test(url.pathname))throw new Error('Copy the calendar export link from Vrbo calendar import/export settings.');
 return url.toString();
}
function asDate(raw:string){
 if(!/^\d{8}$/.test(raw))throw new Error('A calendar contains a timed event. Use an all-day listing calendar. Existing blocks were retained.');
 const date=`${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}`;
 if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw new Error('A calendar contains an invalid date. Existing blocks were retained.');return date;
}
function unescapeIcal(s:string){return s.replace(/\\[nN]/g,'\n').replace(/\\([,;\\])/g,'$1');}
// A deliberately strict all-day calendar subset. Unsupported or malformed input must
// fail the complete snapshot rather than turn unrecognized events into availability.
function calendarError(detail:string):never{throw new Error(`A calendar ${detail}. Existing blocks were retained.`);}
function contentLine(line:string){
 let colon=-1,quoted=false;
 for(let i=0;i<line.length;i++){
  if(line[i]==='"')quoted=!quoted;
  if(line[i]===':'&&!quoted){colon=i;break;}
 }
 if(colon<1||quoted)calendarError('contains a malformed content line');
 const head=line.slice(0,colon),value=line.slice(colon+1);
 const sections:string[]=[];let part='',insideQuote=false;
 for(const char of head){if(char==='"')insideQuote=!insideQuote;if(char===';'&&!insideQuote){sections.push(part);part='';}else part+=char;}
 sections.push(part);
 const name=sections.shift()!;
 if(!/^[A-Za-z0-9-]+$/.test(name))calendarError('contains an invalid property name');
 const params:Record<string,string>={};
 for(const section of sections){
  const equal=section.indexOf('=');
  if(equal<1||!/^[A-Za-z0-9-]+$/.test(section.slice(0,equal))||equal===section.length-1)calendarError('contains a malformed property parameter');
  const key=section.slice(0,equal).toUpperCase(),param=section.slice(equal+1);
  if(params[key]!==undefined)calendarError('contains duplicate property parameters');
  params[key]=param;
 }
 return {name:name.toUpperCase(),params,value};
}
export function parseCalendar(raw:string,channel?:'airbnb'|'vrbo'):CalendarEvent[]{
 const normalized=raw.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
 if(/[\r\u0000]/.test(normalized))calendarError('contains invalid line endings');
 const physical=normalized.split('\n'),lines:string[]=[];
 // Only the final line ending may create an empty line. Interior blank content is invalid.
 if(physical.at(-1)==='')physical.pop();
 for(const line of physical){
  if(/^[ \t]+(?:BEGIN|END)(?:[:; ]|$)/i.test(line))calendarError('contains a folded component delimiter');
  if(/^[ \t]/.test(line)){
   if(!lines.length||!lines.at(-1))calendarError('contains an orphaned folded line');
   lines[lines.length-1]+=line.slice(1);
  }else lines.push(line);
 }
 const events:CalendarEvent[]=[],stack:string[]=[];let fields:Record<string,string>={},closed=false,version=false,calendarStarted=false;
 const children:Record<string,string[]>={VCALENDAR:['VEVENT','VTIMEZONE'],VEVENT:['VALARM'],VTIMEZONE:['STANDARD','DAYLIGHT'],VALARM:[],STANDARD:[],DAYLIGHT:[]};
 const retainedFields=['UID','DTSTART','DTEND','RRULE','RDATE','EXDATE','RECURRENCE-ID','STATUS'];
 for(const line of lines){
  if(!line)calendarError('contains a blank content line');
  const entry=contentLine(line),parent=stack.at(-1);
  if(entry.name==='BEGIN'||entry.name==='END'){
   if(Object.keys(entry.params).length||!/^[A-Za-z0-9-]+$/.test(entry.value))calendarError('contains a malformed component delimiter');
   const component=entry.value.toUpperCase();
   if(!Object.hasOwn(children,component))calendarError('contains an unsupported component');
   if(entry.name==='BEGIN'){
    if(closed)calendarError('contains content after its closing delimiter');
    if(!parent){if(calendarStarted||component!=='VCALENDAR')calendarError('has an invalid calendar envelope');calendarStarted=true;}
    else if(!children[parent].includes(component))calendarError('contains incorrectly nested components');
    stack.push(component);if(component==='VEVENT')fields={};continue;
   }
   if(!parent||parent!==component)calendarError('contains mismatched component delimiters');
   if(component==='VEVENT'){
    if(['RRULE','RDATE','EXDATE','RECURRENCE-ID'].some(name=>Object.hasOwn(fields,name)))throw new Error('This feed contains recurring events, which are not supported yet. Existing blocks were retained.');
    if(!fields.UID||!fields.DTSTART||!fields.DTEND)calendarError('event is missing its UID or dates');
    if(fields.UID.length>1000)calendarError('contains an oversized event UID');
    if(fields.STATUS&&!['TENTATIVE','CONFIRMED','CANCELLED'].includes(fields.STATUS.toUpperCase()))calendarError('contains an unsupported event status');
    const start=asDate(fields.DTSTART),end=asDate(fields.DTEND);
    if(end<=start||Date.parse(end)-Date.parse(start)>1095*86400000)calendarError('contains an unsupported stay length');
    // Exclude only our own exact UID prefix; UID values remain case sensitive.
    if(!fields.UID.startsWith('cohost-')){
     // Booking links are optional evidence. Ignore unsafe/unrecognized link metadata
     // without turning a valid all-day reservation into apparent availability.
     let reservation_url:string|undefined;
     const candidates=[fields.URL,...(unescapeIcal(fields.DESCRIPTION||'').match(/https:\/\/[^\s<>"\\]+/gi)||[])];
     for(const candidate of candidates){if(!candidate)continue;try{reservation_url=reservationBookingUrl(candidate.replace(/[),.;]+$/,''),channel);if(reservation_url)break;}catch{}}
     events.push({uid:unescapeIcal(fields.UID),start,end,cancelled:fields.STATUS?.toUpperCase()==='CANCELLED',...(reservation_url?{reservation_url}:{})});
    }
    if(events.length>3000)throw new Error('This feed contains too many events. Existing blocks were retained.');
   }
   stack.pop();if(component==='VCALENDAR')closed=true;continue;
  }
  if(!parent||closed)calendarError('contains content outside its calendar envelope');
  // Misspelled delimiters cannot be accepted as arbitrary extension properties.
  if(entry.name.startsWith('BEGIN')||entry.name.startsWith('END'))calendarError('contains an unknown component delimiter');
  if(parent==='VCALENDAR'&&entry.name==='VERSION'){
   if(version||Object.keys(entry.params).length||entry.value!=='2.0')calendarError('has an unsupported calendar version');version=true;
  }
  if(parent==='VCALENDAR'&&entry.name==='METHOD'&&entry.value.toUpperCase()!=='PUBLISH')calendarError('has an unsupported publication method');
  if(parent==='VEVENT'&&retainedFields.includes(entry.name)){
   if(Object.hasOwn(fields,entry.name))calendarError('contains duplicate event fields');
   if(['DTSTART','DTEND'].includes(entry.name)){
    const keys=Object.keys(entry.params);
    if(keys.some(key=>key!=='VALUE')||(entry.params.VALUE&&entry.params.VALUE.toUpperCase()!=='DATE'))calendarError('contains a timed or unsupported event date');
   }
   fields[entry.name]=entry.value;
  }
  if(parent==='VEVENT'&&['URL','DESCRIPTION'].includes(entry.name)&&fields[entry.name]===undefined)fields[entry.name]=entry.value;
 }
 if(stack.length||!calendarStarted||!closed||!version)throw new Error('The channel returned an incomplete calendar. Existing blocks were retained.');
 const ids=new Set<string>();for(const event of events){if(ids.has(event.uid))calendarError('contains duplicate event IDs');ids.add(event.uid);}
 return events;
}
export function availabilityIcs(rows:Reservation[],feed:{id:string;property_id:string;unit_id:string|null;channel:string},now=new Date()){
 const stamp=now.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CoHost//Availability//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH'];
 const active=rows.filter(r=>r.status==='confirmed'&&r.property_id===feed.property_id&&r.feed_id!==feed.id&&(feed.unit_id===null||r.unit_id===null||r.unit_id===feed.unit_id));
 for(const r of active){lines.push('BEGIN:VEVENT',`UID:cohost-${r.id}@availability`,`DTSTAMP:${stamp}`,`DTSTART;VALUE=DATE:${r.check_in.replace(/-/g,'')}`,`DTEND;VALUE=DATE:${r.check_out.replace(/-/g,'')}`,'SUMMARY:Unavailable','TRANSP:OPAQUE','END:VEVENT');}
 lines.push('END:VCALENDAR');return lines.join('\r\n')+'\r\n';
}
