import test from 'node:test';
import assert from 'node:assert/strict';
import {completionValues,money,obligationValues,portfolioError,propertyValues,serviceValues} from '../lib/server/portfolio';
import {HttpError} from '../lib/server/http';
const property='11111111-1111-4111-8111-111111111111';
const service={property_id:property,title:'Repair faucet',requested_date:'2026-11-19',category:'repair',priority:'normal',status:'open'};
const obligation={property_id:property,title:'County license renewal',kind:'county_license',due_date:'2026-12-01',recurrence:'annual'};
test('unknown amounts remain null and zero is retained; invalid financial inputs are rejected',()=>{
 assert.equal(money(null),null);assert.equal(money(''),null);assert.equal(money(0),0);assert.equal(money(162.75),162.75);
 for(const invalid of [-1,NaN,Infinity,'120',0.001,1_000_000_001])assert.throws(()=>money(invalid),HttpError);
 assert.equal(serviceValues(service).cost,null);assert.equal(obligationValues({...obligation,amount:0}).amount,0);
});
test('service completion dates are explicit, ordered, and cleared when reopening',()=>{
 assert.throws(()=>serviceValues({...service,status:'completed'}),HttpError);
 assert.throws(()=>serviceValues({...service,status:'completed',completed_date:'2026-11-18'}),/before the requested/);
 assert.equal(serviceValues({...service,status:'completed',completed_date:'2026-11-20'}).completed_date,'2026-11-20');
 const completed={...service,status:'completed',completed_date:'2026-11-20'};
 assert.equal(serviceValues({status:'open'},completed).completed_date,null);
});
test('strict field allowlists prohibit workspace, history and room-mode injection',()=>{
 assert.throws(()=>serviceValues({...service,workspace_id:property}),/unsupported field/);
 assert.throws(()=>obligationValues({...obligation,previous_id:property}),/unsupported field/);
 assert.throws(()=>propertyValues({name:'Townhouse',shared:true}),/unsupported field/);
 assert.throws(()=>propertyValues({},true),/field to update/);
});
test('records cannot be reassigned to another property by PATCH',()=>{
 const other='22222222-2222-4222-8222-222222222222';
 assert.throws(()=>serviceValues({property_id:other},service),/cannot be moved/);
 assert.throws(()=>obligationValues({property_id:other},obligation),/cannot be moved/);
});
test('property input supports unrecorded counts without inventing property details',()=>{
 const result=propertyValues({name:'Unfurnished duplex'});
 assert.equal(result.bedrooms,0);assert.equal(result.bathrooms,0);assert.equal(result.rental_type,'unfurnished');assert.equal(result.county,'');
 assert.throws(()=>propertyValues({name:'Test',bedrooms:1.5}),HttpError);
 assert.throws(()=>propertyValues({name:'Test',rental_type:'holiday'}),HttpError);
});
test('tracker dates and enums are validated and completed obligation dates clear when reopened',()=>{
 assert.throws(()=>obligationValues({...obligation,due_date:'2026-02-30'}),HttpError);
 assert.throws(()=>serviceValues({...service,category:'unknown'}),HttpError);
 assert.throws(()=>obligationValues({...obligation,status:'completed'}),HttpError);
 assert.equal(obligationValues({status:'open'},{...obligation,status:'completed',completed_date:'2026-11-19'}).completed_date,null);
});
test('document links are optional HTTPS links without executable schemes or embedded credentials',()=>{
 assert.equal(obligationValues(obligation).document_url,'');
 assert.equal(obligationValues({...obligation,document_url:'https://drive.google.com/file/d/example/view'}).document_url,'https://drive.google.com/file/d/example/view');
 for(const url of ['javascript:alert(1)','http://example.com','https://user:password@example.com/proof'])assert.throws(()=>obligationValues({...obligation,document_url:url}),HttpError);
});
test('renewal creation always requires explicit choice and next due date',()=>{
 assert.deepEqual(completionValues({completed_date:'2026-11-19',create_next:false}),{completed_date:'2026-11-19',create_next:false,next_due_date:null});
 assert.throws(()=>completionValues({completed_date:'2026-11-19',create_next:true}),/Confirm the next/);
 assert.throws(()=>completionValues({completed_date:'2026-11-19',create_next:false,next_due_date:'2027-11-19'}),/Select create next/);
 assert.throws(()=>completionValues({completed_date:'2026-11-19',create_next:'true'}),HttpError);
});
test('conflicts have an actionable HTTP409 response',()=>{
 assert.throws(()=>portfolioError({message:'PORTFOLIO_CONFLICT: Resolve future reservations before changing this property type'}),(error:unknown)=>error instanceof HttpError&&error.status===409&&/future reservations/.test(error.message));
});
