import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOwnerReference} from '../lib/server/owner-reference';

const property={name:'Demo House',location:'Sample location',bedrooms:2,bathrooms:1.5,shared:false,color:'#71839a'};
const contact={name:'Sample Provider',category:'Maintenance',property_name:'Demo House',phone:'202-555-0100'};
const payload=(properties:unknown[]=[property],contacts:unknown[]=[contact])=>JSON.stringify({properties,contacts});

test('missing owner configuration returns no records and has no hardcoded fallback',()=>{
 assert.equal(parseOwnerReference(undefined),null);
 assert.equal(parseOwnerReference(''),null);
 assert.equal(parseOwnerReference(' \n\t'),null);
});
test('valid private configuration preserves known fields and leaves unknown contact details blank',()=>{
 const result=parseOwnerReference(payload());
 assert.equal(result?.properties.length,1);assert.equal(result?.contacts.length,1);
 assert.equal(result?.contacts[0].property_name,'Demo House');
 assert.equal(result?.contacts[0].email,'');assert.equal(result?.contacts[0].availability,'');assert.equal(result?.contacts[0].rate,'');
});
test('invalid configuration errors never include private record values',()=>{
 const secret='sensitive-value-that-must-not-appear';
 for(const raw of [secret,JSON.stringify({properties:[{...property,bedrooms:secret}],contacts:[]}),JSON.stringify({properties:[],contacts:[{...contact,password:secret}]})]){
  assert.throws(()=>parseOwnerReference(raw),(error:unknown)=>error instanceof Error&&/Invalid owner reference field/.test(error.message)&&!error.message.includes(secret));
 }
});
test('property and contact shapes are bounded and unexpected fields are rejected',()=>{
 assert.throws(()=>parseOwnerReference('{}'));
 assert.throws(()=>parseOwnerReference(payload([],[])));
 assert.throws(()=>parseOwnerReference(JSON.stringify({properties:[],contacts:[],token:'sample'})));
 assert.throws(()=>parseOwnerReference(payload([{...property,bedrooms:'2'}],[])));
 assert.throws(()=>parseOwnerReference(payload([{...property,shared:'false'}],[])));
 assert.throws(()=>parseOwnerReference(payload([{...property,color:'javascript:alert(1)'}],[])));
 assert.throws(()=>parseOwnerReference(payload([property],[{...contact,notes:'x'.repeat(2001)}])));
 assert.throws(()=>parseOwnerReference('x'.repeat(128001)));
});
test('property mappings reject duplicate properties and unknown contact assignments',()=>{
 assert.throws(()=>parseOwnerReference(payload([property,property],[])),/duplicate name/);
 assert.throws(()=>parseOwnerReference(payload([property],[{...contact,property_name:'Unknown property'}])),/property_name/);
 const result=parseOwnerReference(payload([],[{name:'Sample Provider',category:'Cleaning',property_name:'Lawton'}]));
 assert.equal(result?.contacts[0].property_name,'Lawton');
});
test('optional unassigned contacts and partial imports remain valid without invented details',()=>{
 const result=parseOwnerReference(payload([],[{name:'Sample Provider',category:'Inspection'}]));
 assert.equal(result?.properties.length,0);assert.equal(result?.contacts[0].property_name,null);
 assert.equal(result?.contacts[0].phone,'');assert.equal(result?.contacts[0].company,'');
});
