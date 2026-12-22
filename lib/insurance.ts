import type { InsuranceAttention, InsurancePolicy, InsurancePolicyValues, InsuranceReview, InsuranceReviewValues } from "./insurance-types";
export function insuranceToday(now=new Date()):string{return new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);}
export function insuranceAnnualReviewDate(policy:Pick<InsurancePolicy,"last_reviewed_on">):string|null{
 if(!policy.last_reviewed_on)return null;
 const [year,month,day]=policy.last_reviewed_on.split("-").map(Number),last=new Date(Date.UTC(year+1,month,0)).getUTCDate();
 return `${year+1}-${String(month).padStart(2,"0")}-${String(Math.min(day,last)).padStart(2,"0")}`;
}
export function insuranceReviewBaseline(policy:InsurancePolicy,reviews:InsuranceReview[],reviewedOn:string):number|null{
 const latest=reviews.filter(review=>review.policy_id===policy.id).sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id))[0];
 if(!latest||!policy.effective_date)return policy.previous_annual_premium;
 const annualDue=insuranceAnnualReviewDate({last_reviewed_on:latest.reviewed_on});
 if(policy.effective_date>latest.effective_date||annualDue!==null&&reviewedOn>=annualDue)return latest.annual_premium;
 if(policy.effective_date===latest.effective_date)return latest.previous_annual_premium;
 return policy.previous_annual_premium;
}
export function premiumComparison(previous:number|null,current:number|null){
 if(previous===null||current===null)return {amount:null,percent:null,increased:null};
 const before=Math.round(previous*100),after=Math.round(current*100),delta=after-before;
 return {amount:delta/100,percent:before===0?null:Math.round(delta/before*10000)/100,increased:delta>0};
}
export function insuranceMissingFields(policy:InsurancePolicyValues):string[]{
 const issues:string[]=[];
 if(!policy.carrier.trim())issues.push("Confirm the insurer.");
 if(!policy.policy_number.trim())issues.push("Confirm the policy number.");
 if(!policy.effective_date)issues.push("Confirm the policy effective date.");
 if(!policy.expiration_date)issues.push("Confirm the policy expiration date.");
 if(!policy.renewal_date)issues.push("Confirm the renewal date.");
 if(policy.previous_annual_premium===null)issues.push("Confirm the previous annual premium; do not assume zero.");
 if(policy.annual_premium===null)issues.push("Confirm the annual premium under review.");
 if(!policy.evidence_reference.trim())issues.push("Record the declarations page, insurer confirmation, or other verification reference.");
 return issues;
}
export function insuranceReviewIssues(policy:InsurancePolicyValues&Partial<Pick<InsurancePolicy,"review_required"|"last_reviewed_on">>,today=insuranceToday(),values?:InsuranceReviewValues):string[]{
 const issues=insuranceMissingFields(policy);
 if(policy.status!=="active")issues.push("Verify active coverage and resolve any cancellation or nonrenewal notice before completing the annual check.");
 if(policy.cancellation_date)issues.push("Resolve the recorded cancellation notice and verify current coverage before completing the check.");
 if(policy.effective_date&&policy.effective_date>today)issues.push("The policy is not yet effective. Keep this review open until active coverage is verified.");
 if(policy.expiration_date&&policy.expiration_date<=today)issues.push("The recorded policy has expired. Verify renewed coverage.");
 if(policy.effective_date&&policy.expiration_date&&policy.expiration_date<=policy.effective_date)issues.push("Expiration must be after the effective date.");
 if(policy.renewal_date&&policy.expiration_date&&policy.renewal_date<policy.expiration_date)issues.push("The renewal date must be on or after the recorded expiration date.");
 if(values){
  const annualDue=policy.last_reviewed_on?insuranceAnnualReviewDate({last_reviewed_on:policy.last_reviewed_on}):null;
  if(policy.review_required===false&&annualDue&&today>=annualDue&&values.reviewed_on<annualDue)issues.push("Use the actual annual check date on or after the annual review due date.");
  if(!values.reviewed_by.trim())issues.push("Record who performed the check.");
  if(!values.evidence_reference.trim())issues.push("Record the review evidence reference.");
  if(!values.coverage_verified||!values.dates_verified||!values.premium_verified)issues.push("Confirm coverage, dates, and the annual premium comparison.");
  if(values.reviewed_on>today)issues.push("The review date cannot be in the future.");
  if(policy.effective_date&&values.reviewed_on<policy.effective_date)issues.push("The review date cannot predate this policy term.");
 }
 return [...new Set(issues)];
}
export function insuranceAttention(policy:InsurancePolicy,reviews:InsuranceReview[],today=insuranceToday()):InsuranceAttention{
 const history=reviews.filter(review=>review.policy_id===policy.id);
 const unacknowledged=history.filter(review=>review.increase_amount>0&&!review.owner_acknowledged_at).length;
 const compared=premiumComparison(policy.previous_annual_premium,policy.annual_premium);
 const annualDue=insuranceAnnualReviewDate(policy),annualReviewDue=annualDue!==null&&annualDue<=today;
 const days=policy.renewal_date?Math.round((Date.parse(policy.renewal_date+"T12:00:00Z")-Date.parse(today+"T12:00:00Z"))/86400000):null;
 const result:InsuranceAttention={severity:"ok",label:"Up to date",messages:[],days_to_renewal:days,increase_amount:compared.amount,increase_percent:compared.percent,unacknowledged_increases:unacknowledged};
 if(policy.status==="replaced"){
  if(unacknowledged)return {...result,severity:"warning",label:"Owner review needed",messages:["A recorded premium increase still needs the owner's acknowledgement."]};
  return {...result,severity:"info",label:"Replaced policy",messages:["Historical policy. Confirm its replacement is recorded separately."]};
 }
 if(policy.cancellation_date!==null&&policy.cancellation_date<=today||policy.status==="canceled"||policy.status==="nonrenewed"||policy.status==="lapsed"||(policy.expiration_date!==null&&policy.expiration_date<=today)){
  result.severity="urgent";result.label=policy.status==="canceled"?"Recorded policy canceled":policy.status==="nonrenewed"?"Recorded policy not renewed":policy.status==="lapsed"?"Recorded policy lapsed":policy.cancellation_date?"Cancellation notice recorded":"Recorded policy expired";
  result.messages.push("Urgent: confirm current coverage with the insurer and record replacement or reinstatement evidence. This record alone does not establish the property has no other coverage.");
 }
 if(policy.cancellation_date&&policy.cancellation_date>today)result.messages.push(`A cancellation notice is recorded for ${policy.cancellation_date}; confirm continuing coverage before that date.`);
 if(policy.status==="unknown")result.messages.push("Coverage status is unconfirmed.");
 if(policy.status==="pending_renewal")result.messages.push("Renewal is pending; do not treat it as confirmed active coverage.");
 if(!policy.renewal_date)result.messages.push("Establish the actual renewal date before scheduling annual checks.");
 if(unacknowledged)result.messages.push("A recorded premium increase needs the owner's acknowledgement.");
 if(compared.increased&&policy.review_required)result.messages.push("The annual premium is higher; verify the comparison and flag it to the owner.");
 if(days!==null&&days<=60){result.messages.push(days<0?"The recorded renewal date has passed.":days<=7?"Renewal is within 7 days.":days<=30?"Renewal is within 30 days.":"Renewal is within 60 days.");}
 if(annualReviewDue)result.messages.push(`The annual insurance check was due ${annualDue}, even if the policy term lasts longer.`);
 if(policy.review_required)result.messages.push("The annual insurance check is incomplete.");
 if(insuranceMissingFields(policy).length)result.messages.push("Policy dates, premiums, or verification details still need confirmation.");
 if(result.severity!=="urgent"&&result.messages.length){result.severity="warning";result.label=unacknowledged?"Owner review needed":compared.increased&&policy.review_required?"Premium increase to verify":!policy.renewal_date?"Dates needed":"Annual check needed";}
 if(!result.messages.length)result.messages.push("Active policy details and annual premium comparison have been reviewed.");
 return result;
}
