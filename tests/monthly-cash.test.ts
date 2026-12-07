import test from "node:test";
import assert from "node:assert/strict";
import {calculateMonthlyCash,deriveMonthlyCashIncome,emptyMonthlyCashPayload,cashMonthEnd,previousCashMonth} from "../lib/monthly-cash";
import type {CashExpenseLine,CashIncomeEntry,MonthlyCashPayload} from "../lib/monthly-cash-types";
const month="2026-11-01",today="2026-12-07";
const line=(values:Partial<CashExpenseLine>={}):CashExpenseLine=>({id:"11111111-1111-4111-8111-111111111111",group:"operating",label:"Utilities",category:"utilities",amount_due:100,cash_paid:100,unpaid_due:0,source_type:"manual",source_id:null,source_reference:"",notes:"",...values});
const entry=(values:Partial<CashIncomeEntry>={}):CashIncomeEntry=>({id:"33333333-3333-4333-8333-333333333333",kind:"payment",date:"2026-11-05",amount:900,earned_amount:900,channel:"airbnb",reference:"Example payout",counterparty:"Example guest",notes:"",...values});
function complete(values:Partial<MonthlyCashPayload>={}):MonthlyCashPayload{return {...emptyMonthlyCashPayload(month,today),income_earned:1000,cash_collected:900,income_entries:[entry(),entry({id:"44444444-4444-4444-8444-444444444444",kind:"earned",amount:100,earned_amount:null})],opening_cash:200,owner_contributions:100,owner_distributions:0,reserve_opening:300,reserve_target:100,reserve_funded:80,reserve_withdrawn:20,minimum_cash_buffer:50,reported_closing_cash:840,expenses:[line(),line({id:"22222222-2222-4222-8222-222222222222",group:"obligation",label:"Mortgage",amount_due:300,cash_paid:200,unpaid_due:100})],income_complete:true,costs_complete:true,obligations_complete:true,reserves_complete:true,bank_reconciled:true,...values};}
test("cash math separates income, cash, owner funding, unpaid obligations and reserve transfers without double counting",()=>{
 const c=calculateMonthlyCash(complete(),month,today);
 assert.equal(c.income_earned,1000);assert.equal(c.cash_collected,900);assert.equal(c.total_paid,300);
 assert.equal(c.closing_cash,840);assert.equal(c.reserve_closing,360);assert.equal(c.reserve_gap,20);
 assert.equal(c.cash_after_obligations,670);assert.equal(c.additional_owner_cash_required,0);assert.equal(c.total_owner_support,100);assert.equal(c.distributable_cash,670);assert.equal(c.ready_for_distribution,true);
});
test("unknown values never turn into zero income, funding, expense balances or distribution amounts",()=>{
 const blank=calculateMonthlyCash(emptyMonthlyCashPayload(month,today),month,today);
 assert.equal(blank.cash_collected,null);assert.equal(blank.total_paid,null);assert.equal(blank.closing_cash,null);assert.equal(blank.cash_after_obligations,null);assert.equal(blank.distributable_cash,null);assert.equal(blank.known_total_paid,0);
 const partial=calculateMonthlyCash(complete({expenses:[line({cash_paid:null,unpaid_due:null})]}),month,today);assert.equal(partial.total_paid,null);assert.equal(partial.unpaid_due,null);assert.equal(partial.distributable_cash,null);
 const zero=calculateMonthlyCash(complete({income_entries:[],income_earned:0,cash_collected:0,opening_cash:0,owner_contributions:0,reserve_opening:0,reserve_target:0,reserve_funded:0,reserve_withdrawn:0,minimum_cash_buffer:0,reported_closing_cash:0,expenses:[]}),month,today);assert.equal(zero.distributable_cash,0);assert.equal(zero.ready_for_distribution,true);
});
test("previously settled bills do not become unpaid just because no cash was paid in this report month",()=>{
 const p=complete({expenses:[line({amount_due:200,cash_paid:0,unpaid_due:0})],reported_closing_cash:1140});const c=calculateMonthlyCash(p,month,today);
 assert.equal(c.amount_due,200);assert.equal(c.total_paid,0);assert.equal(c.unpaid_due,0);assert.equal(c.cash_after_obligations,1070);
});
test("owner support shows money already contributed plus only the remaining funding gap",()=>{
 const p=complete({income_entries:[entry({kind:"earned",amount:1000,earned_amount:null})],cash_collected:0,reported_closing_cash:-60});const c=calculateMonthlyCash(p,month,today);
 assert.equal(c.closing_cash,-60);assert.equal(c.cash_after_obligations,-230);assert.equal(c.additional_owner_cash_required,230);assert.equal(c.total_owner_support,330);assert.equal(c.distributable_cash,0);
});
test("distribution remains unconfirmed for an open period, missing review, unreconciled bank or invalid reserves",()=>{
 assert.equal(calculateMonthlyCash(complete({bank_reconciled:false}),month,today).distributable_cash,null);
 assert.equal(calculateMonthlyCash(complete({reported_closing_cash:840.01}),month,today).distributable_cash,null);
 assert.equal(calculateMonthlyCash(complete({reserve_opening:0,reserve_withdrawn:1000}),month,today).distributable_cash,null);
 assert.equal(calculateMonthlyCash(complete({as_of_date:"2026-11-20"}),month,today).distributable_cash,null);
 assert.equal(calculateMonthlyCash(complete({as_of_date:"2026-12-07"}),"2026-12-01",today).period_closed,false);
});
test("cash calculations stay exact to cents and preserve overfunded reserve balances",()=>{
 const p=complete({income_entries:[entry({amount:0.1,earned_amount:0.1})],cash_collected:0.1,opening_cash:0.2,owner_contributions:0,reserve_withdrawn:0,reserve_opening:0,reserve_target:0.1,reserve_funded:0.2,minimum_cash_buffer:0,reported_closing_cash:0.1,expenses:[]});const c=calculateMonthlyCash(p,month,today);
 assert.equal(c.closing_cash,0.1);assert.equal(c.reserve_gap,0);assert.equal(c.distributable_cash,0.1);
 assert.equal(cashMonthEnd("2028-02-01"),"2028-02-29");assert.equal(previousCashMonth("2026-01-08"),"2025-12-01");
});
test("individual receipts/refunds keep cash timing, earned allocations and uncollected recognition separate",()=>{
 const ledger=[entry({amount:500,earned_amount:200}),entry({id:"55555555-5555-4555-8555-555555555555",kind:"refund",amount:50,earned_amount:20}),entry({id:"66666666-6666-4666-8666-666666666666",kind:"earned",amount:80,earned_amount:null})];
 assert.deepEqual(deriveMonthlyCashIncome(ledger,true),{cash_collected:450,income_earned:260,known_income_earned:260,allocations_complete:true});
 const unknown=deriveMonthlyCashIncome([entry({earned_amount:null})],true);assert.equal(unknown.cash_collected,900);assert.equal(unknown.income_earned,null);assert.equal(unknown.allocations_complete,false);
 const otherPeriod=deriveMonthlyCashIncome([entry({earned_amount:0})],true);assert.equal(otherPeriod.cash_collected,900);assert.equal(otherPeriod.income_earned,0);
 const calc=calculateMonthlyCash(complete({income_earned:999999,cash_collected:999999}),month,today);assert.equal(calc.cash_collected,900);assert.equal(calc.income_earned,1000);assert.equal(calc.closing_cash,840);
});
