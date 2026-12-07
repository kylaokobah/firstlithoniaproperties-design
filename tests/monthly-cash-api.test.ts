import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseClient} from "../lib/server/postgres-query";
import {HttpError} from "../lib/server/http";
import {emptyMonthlyCashPayload} from "../lib/monthly-cash";
import {cashIncomeEntryValues,monthlyCashPayloadValues,monthlyCashSaveValues,saveMonthlyCashReport,monthlyCashVersion,buildMonthlyCashSources,monthlyCashBody,monthlyCashError} from "../lib/server/monthly-cash";
import type {UtilityAccount,UtilityInvoice} from "../lib/utilities-types";
import type {AnnualCostPlan} from "../lib/operating-cost-types";
import type {Obligation} from "../lib/portfolio-types";
const workspace="11111111-1111-4111-8111-111111111111",property="22222222-2222-4222-8222-222222222222",id="33333333-3333-4333-8333-333333333333",stamp="2026-12-07T10:11:12.123456+00:00",month="2026-11-01",today="2026-12-07";
const payload=()=>emptyMonthlyCashPayload(month,today);
const manual={id,group:"operating",label:"Power",category:"electricity",amount_due:100,cash_paid:0,unpaid_due:100,source_type:"manual",source_id:null,source_reference:"",notes:""};
const incomeEntry={id,kind:"payment",date:"2026-11-12",amount:100,earned_amount:100,channel:"airbnb",reference:"Payout reference",counterparty:"Example guest",notes:""};
test("cash report validation preserves nulls, signed net cash, explicit balances and exact concurrency tokens",()=>{
 const v=monthlyCashSaveValues({property_id:property,month,payload:{...payload(),income_entries:[{...incomeEntry,kind:"refund",amount:25,earned_amount:0}],income_earned:0,cash_collected:-25,expenses:[manual]},expected_updated_at:null},today);assert.equal(v.payload.cash_collected,-25);assert.equal(v.payload.opening_cash,null);assert.equal(v.expected_updated_at,null);
 assert.equal(monthlyCashSaveValues({property_id:property,month,payload:payload(),expected_updated_at:stamp},today).expected_updated_at,stamp);
 for(const forged of [{workspace_id:workspace},{version:40},{snapshot:{}},{month:"2026-11-02"},{expected_updated_at:undefined}])assert.throws(()=>monthlyCashSaveValues({property_id:property,month,payload:payload(),expected_updated_at:null,...forged},today),HttpError);
 for(const changes of [{owner_contributions:-1},{cash_collected:1.001},{reserve_funded:"1"},{bank_reconciled:"true"},{as_of_date:"2026-12-01"},{extra:"forged"},{reserve_opening:0,reserve_funded:0,reserve_withdrawn:1}])assert.throws(()=>monthlyCashPayloadValues({...payload(),...changes},month,today),HttpError);
});
test("cash lines reject duplicate costs, forged source identity and impossible unpaid balances",()=>{
 for(const expenses of [[manual,manual],[{...manual,unpaid_due:101}],[{...manual,source_type:"manual",source_id:id}],[{...manual,source_type:"utility_invoice",source_id:null}],[{...manual,id:"not-id"}]])assert.throws(()=>monthlyCashPayloadValues({...payload(),expenses},month,today),HttpError);
 const source={...manual,source_type:"utility_invoice",source_id:id};assert.throws(()=>monthlyCashPayloadValues({...payload(),expenses:[source,{...source,id:"44444444-4444-4444-8444-444444444444"}]},month,today),/same source/);
});
test("sources distinguish billed amounts, actual payment months and unknown completion evidence",()=>{
 const account={id,property_id:property,provider:"Provider",name:"Service",category:"electricity"} as UtilityAccount;
 const base={account_id:id,property_id:property,amount:100,payment_status:"paid",billing_month:month,paid_date:"2026-10-20"} as UtilityInvoice;
 const invoices=[{...base,id:"a"},{...base,id:"b",billing_month:"2026-10-01",paid_date:"2026-11-12"},{...base,id:"c",payment_status:"unknown",paid_date:null},{...base,id:"d",paid_date:"2026-12-02"}] as UtilityInvoice[];
 const source=buildMonthlyCashSources(month,"2026-11-30",[account],invoices,[],[],[]);
 assert.equal(source.known_billed_costs,300);assert.equal(source.confirmed_paid_costs,100);
 assert.equal(source.rows.find(r=>r.source_id==="a")?.cash_paid,0);assert.equal(source.rows.find(r=>r.source_id==="a")?.unpaid_due,0);
 assert.equal(source.rows.find(r=>r.source_id==="b")?.amount_due,0);assert.equal(source.rows.find(r=>r.source_id==="b")?.cash_paid,100);
 assert.equal(source.rows.find(r=>r.source_id==="c")?.cash_paid,null);assert.equal(source.rows.find(r=>r.source_id==="c")?.unpaid_due,null);
 assert.equal(source.rows.find(r=>r.source_id==="d")?.cash_paid,0);assert.equal(source.rows.find(r=>r.source_id==="d")?.unpaid_due,100);
});
test("annual planning only suggests direct known funding and never becomes actual cash",()=>{
 const plan={id,active:true,year:2026,title:"Annual inspection",category:"inspection",cost_basis:"rate",funding_method:"direct",amount_per_occurrence:101,occurrences_per_year:1} as AnnualCostPlan;
 const source=buildMonthlyCashSources(month,"2026-11-30",[],[],[],[],[plan,{...plan,id:"escrow",funding_method:"mortgage_escrow",amount_per_occurrence:5000},{...plan,id:"quote",cost_basis:"quote",amount_per_occurrence:200}]);
 assert.equal(source.suggested_monthly_reserve,8.42);assert.equal(source.confirmed_paid_costs,0);assert.ok(source.rows.every(r=>r.adoptable===false&&r.cash_paid===null));assert.equal(source.reserve_unknown_count,1);
});
test("older unpaid and unresolved records remain visible without inventing arrears or current-month spending",()=>{
 const account={id,property_id:property,provider:"Provider",name:"Service",category:"electricity"} as UtilityAccount;
 const base={account_id:id,property_id:property,amount:100,payment_status:"unpaid",billing_month:"2026-10-01",paid_date:null} as UtilityInvoice;
 const invoices=[{...base,id:"old-unpaid"},{...base,id:"old-unknown",payment_status:"unknown"},{...base,id:"paid-later",payment_status:"paid",paid_date:"2026-12-02"},{...base,id:"settled",payment_status:"paid",paid_date:"2026-10-15"}] as UtilityInvoice[];
 const obligation={id:"overdue",property_id:property,title:"License",kind:"county_license",due_date:"2026-10-20",amount:50,status:"open",completed_date:null} as Obligation;
 const source=buildMonthlyCashSources(month,"2026-11-30",[account],invoices,[],[obligation,{...obligation,id:"done",status:"completed",completed_date:"2026-10-25"}],[]);
 assert.equal(source.known_billed_costs,0);assert.equal(source.confirmed_paid_costs,0);assert.equal(source.rows.find(r=>r.source_id==="old-unpaid")?.kind,"invoice_outstanding");assert.equal(source.rows.find(r=>r.source_id==="old-unpaid")?.unpaid_due,100);
 assert.equal(source.rows.find(r=>r.source_id==="old-unknown")?.unpaid_due,null);assert.equal(source.rows.find(r=>r.source_id==="old-unknown")?.cash_paid,null);
 assert.equal(source.rows.find(r=>r.source_id==="paid-later")?.unpaid_due,100);assert.equal(source.rows.find(r=>r.source_id==="settled"),undefined);
 assert.equal(source.rows.find(r=>r.source_id==="overdue")?.unpaid_due,null);assert.equal(source.rows.find(r=>r.source_id==="done"),undefined);assert.ok(source.warnings.some(w=>w.includes("$200.00")));assert.ok(source.warnings.some(w=>w.includes("not automatically a debt")));
});
test("saved revisions and cash writes bind the authorized workspace and preserve the requested version",async()=>{
 const calls:{sql:string;values:unknown[]}[]=[];const db=new DatabaseClient(async(sql,values)=>{calls.push({sql,values});return{rows:sql.includes('save_monthly_cash_report')?[{data:{id,version:1}}]:[]};});
 const v=monthlyCashSaveValues({property_id:property,month,payload:payload(),expected_updated_at:null},today);await saveMonthlyCashReport(db,workspace,v);assert.deepEqual(calls[0].values,[workspace,property,month,JSON.stringify(v.payload),null]);
 await assert.rejects(monthlyCashVersion(db,workspace,id,2),(e:HttpError)=>e.status===404);assert.deepEqual(calls[1].values,[workspace,id,2]);assert.match(calls[1].sql,/"workspace_id" = \$1/);
 await assert.rejects(monthlyCashVersion(db,workspace,id,0),HttpError);
});
test("report body size errors and database conflicts stay bounded and do not leak details",async()=>{
 await assert.rejects(monthlyCashBody(new Request("https://example.test",{method:"POST",body:"x".repeat(524289)})),(e:HttpError)=>e.status===413);
 assert.throws(()=>monthlyCashError({message:"MONTHLY_CASH_CONFLICT: private id"}),(e:HttpError)=>e.status===409&&!e.message.includes("private"));
 assert.throws(()=>monthlyCashError({message:"password private database value"}),(e:HttpError)=>!e.message.includes("password"));
});
test("individual income entries reject bad dates, duplicate identities, invalid allocations and forged totals",()=>{
 assert.equal(cashIncomeEntryValues({...incomeEntry,earned_amount:0},month,"2026-11-30").earned_amount,0);
 assert.equal(cashIncomeEntryValues({...incomeEntry,kind:"earned",amount:-10,earned_amount:null},month,"2026-11-30").amount,-10);
 for(const change of [{date:"2026-10-31"},{date:"2026-11-25"},{amount:-1},{amount:0},{amount:1.001},{earned_amount:101},{earned_amount:-1},{kind:"earned",earned_amount:1},{channel:"bank secret"}])assert.throws(()=>cashIncomeEntryValues({...incomeEntry,...change},month,"2026-11-20"),HttpError);
 const correct={...payload(),income_entries:[incomeEntry],income_earned:100,cash_collected:100};assert.equal(monthlyCashPayloadValues(correct,month,today).cash_collected,100);
 for(const change of [{income_earned:200},{cash_collected:0},{income_entries:[incomeEntry,incomeEntry]},{income_entries:Array.from({length:201},()=>incomeEntry)}])assert.throws(()=>monthlyCashPayloadValues({...correct,...change},month,today),HttpError);
 const unknown=monthlyCashPayloadValues({...payload(),income_entries:[{...incomeEntry,earned_amount:null}],income_earned:null,cash_collected:100,income_complete:true},month,today);assert.equal(unknown.income_earned,null);
});
