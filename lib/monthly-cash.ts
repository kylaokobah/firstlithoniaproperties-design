import type { CashIncomeEntry, MonthlyCashPayload, MonthlyCashCalculation } from "./monthly-cash-types";

const cents = (value: number) => Math.round(value * 100);
const dollars = (value: number) => value / 100;
export function deriveMonthlyCashIncome(entries: CashIncomeEntry[], incomeComplete: boolean) {
  let collected=0,earned=0,allocationsComplete=true;
  for(const entry of entries){if(entry.kind==="earned"){earned+=cents(entry.amount);continue;}const sign=entry.kind==="refund"?-1:1;collected+=sign*cents(entry.amount);if(entry.earned_amount===null)allocationsComplete=false;else earned+=sign*cents(entry.earned_amount);}
  const noEvidence=entries.length===0&&!incomeComplete;
  return {cash_collected:noEvidence?null:dollars(collected),income_earned:noEvidence||!allocationsComplete?null:dollars(earned),known_income_earned:dollars(earned),allocations_complete:allocationsComplete};
}
export function cashMonthEnd(month: string) { const [year,m]=month.slice(0,7).split("-").map(Number);return new Date(Date.UTC(year,m,0)).toISOString().slice(0,10); }
export function previousCashMonth(today: string) { const [year,m]=today.slice(0,7).split("-").map(Number);return new Date(Date.UTC(year,m-2,1)).toISOString().slice(0,10); }
export function shiftCashMonth(month: string, offset: number) {const [year,m]=month.slice(0,7).split("-").map(Number);return new Date(Date.UTC(year,m-1+offset,1)).toISOString().slice(0,10);}
export function emptyMonthlyCashPayload(month: string, today: string): MonthlyCashPayload {
  return {as_of_date:cashMonthEnd(month)<today?cashMonthEnd(month):today,prepared_by:"",income_earned:null,cash_collected:null,income_entries:[],opening_cash:null,owner_contributions:null,owner_distributions:null,reserve_opening:null,reserve_target:null,reserve_funded:null,reserve_withdrawn:null,minimum_cash_buffer:null,reported_closing_cash:null,expenses:[],income_complete:false,costs_complete:false,obligations_complete:false,reserves_complete:false,bank_reconciled:false,income_notes:"",reserve_notes:"",owner_cash_notes:"",notes:""};
}
export function calculateMonthlyCash(payload: MonthlyCashPayload, month: string, assessmentDate: string): MonthlyCashCalculation {
  const income=deriveMonthlyCashIncome(payload.income_entries,payload.income_complete);
  const exactSum=(values:(number|null)[], emptyConfirmed:boolean) => values.some(v=>v===null)||(!values.length&&!emptyConfirmed)?null:dollars(values.reduce<number>((n,v)=>n+cents(v!),0));
  const known=(values:(number|null)[])=>dollars(values.reduce<number>((n,v)=>n+(v===null?0:cents(v)),0));
  const operating=payload.expenses.filter(x=>x.group==="operating"),obligations=payload.expenses.filter(x=>x.group==="obligation");
  const operatingPaid=exactSum(operating.map(x=>x.cash_paid),payload.costs_complete);
  const obligationPaid=exactSum(obligations.map(x=>x.cash_paid),payload.obligations_complete);
  const allCostsConfirmed=payload.costs_complete&&payload.obligations_complete;
  const totalPaid=operatingPaid===null||obligationPaid===null?null:dollars(cents(operatingPaid)+cents(obligationPaid));
  const amountDue=exactSum(payload.expenses.map(x=>x.amount_due),allCostsConfirmed);
  const unpaidDue=exactSum(payload.expenses.map(x=>x.unpaid_due),allCostsConfirmed);
  const reserveGap=payload.reserve_target===null||payload.reserve_funded===null?null:dollars(Math.max(0,cents(payload.reserve_target)-cents(payload.reserve_funded)));
  const reserveClosing=[payload.reserve_opening,payload.reserve_funded,payload.reserve_withdrawn].some(v=>v===null)?null:dollars(cents(payload.reserve_opening!)+cents(payload.reserve_funded!)-cents(payload.reserve_withdrawn!));
  const closingInputs=[payload.opening_cash,income.cash_collected,payload.owner_contributions,payload.reserve_withdrawn,totalPaid,payload.reserve_funded,payload.owner_distributions];
  const closingCash=closingInputs.some(v=>v===null)?null:dollars(cents(payload.opening_cash!)+cents(income.cash_collected!)+cents(payload.owner_contributions!)+cents(payload.reserve_withdrawn!)-cents(totalPaid!)-cents(payload.reserve_funded!)-cents(payload.owner_distributions!));
  const bankDifference=closingCash===null||payload.reported_closing_cash===null?null:dollars(cents(payload.reported_closing_cash)-cents(closingCash));
  const after=closingCash===null||unpaidDue===null||reserveGap===null||payload.minimum_cash_buffer===null?null:dollars(cents(closingCash)-cents(unpaidDue)-cents(reserveGap)-cents(payload.minimum_cash_buffer));
  const gap=after===null?null:dollars(Math.max(0,-cents(after)));
  const ownerSupport=payload.owner_contributions===null||gap===null?null:dollars(cents(payload.owner_contributions)+cents(gap));
  const monetary=[income.income_earned,income.cash_collected,payload.opening_cash,payload.owner_contributions,payload.owner_distributions,payload.reserve_opening,payload.reserve_target,payload.reserve_funded,payload.reserve_withdrawn,payload.minimum_cash_buffer,payload.reported_closing_cash,amountDue,totalPaid,unpaidDue];
  const figuresComplete=monetary.every(v=>v!==null);
  const reviewComplete=payload.income_complete&&payload.costs_complete&&payload.obligations_complete&&payload.reserves_complete&&payload.bank_reconciled;
  const periodClosed=month.slice(0,7)<assessmentDate.slice(0,7)&&payload.as_of_date===cashMonthEnd(month);
  const issues:string[]=[];
  if(!figuresComplete)issues.push("Complete missing figures; enter zero explicitly where no amount applies.");
  if(!income.allocations_complete)issues.push("Allocate each payment/refund's earned portion for this month. Missing allocations remain unknown, even after income review.");
  if(!reviewComplete)issues.push("Complete the income, costs, obligations, reserves, and bank review checks.");
  if(bankDifference===null)issues.push("Enter and reconcile the closing unrestricted bank balance.");
  else if(cents(bankDifference)!==0)issues.push("The reported bank balance does not reconcile to the cash movement calculation.");
  if(reserveClosing!==null&&reserveClosing<0)issues.push("Reserve withdrawals exceed the recorded opening reserve balance and funding.");
  if(!periodClosed)issues.push("This is an interim or open-period report; a distribution amount is not confirmed.");
  const ready=figuresComplete&&reviewComplete&&periodClosed&&bankDifference===0&&reserveClosing!==null&&reserveClosing>=0;
  return {income_earned:income.income_earned,cash_collected:income.cash_collected,amount_due:amountDue,known_amount_due:known(payload.expenses.map(x=>x.amount_due)),operating_paid:operatingPaid,obligation_paid:obligationPaid,total_paid:totalPaid,known_total_paid:known(payload.expenses.map(x=>x.cash_paid)),unpaid_due:unpaidDue,known_unpaid_due:known(payload.expenses.map(x=>x.unpaid_due)),reserve_gap:reserveGap,reserve_closing:reserveClosing,closing_cash:closingCash,bank_difference:bankDifference,cash_after_obligations:after,additional_owner_cash_required:gap,total_owner_support:ownerSupport,distributable_cash:ready&&after!==null?Math.max(0,after):null,ready_for_distribution:ready,period_closed:periodClosed,figures_complete:figuresComplete,review_complete:reviewComplete,issues};
}
