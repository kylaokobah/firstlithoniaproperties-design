import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildMonthlyCashPdf,monthlyCashPdfFilename,monthlyCashPdfMoney } from "../lib/server/monthly-cash-pdf";
import { emptyMonthlyCashPayload } from "../lib/monthly-cash";
import type { MonthlyCashSnapshot } from "../lib/monthly-cash-types";

function snapshot():MonthlyCashSnapshot{return {report_id:"11111111-1111-4111-8111-111111111111",property:{id:"22222222-2222-4222-8222-222222222222",name:"Example rental",location:"",rental_type:"furnished",county:"",state:""},month:"2026-11-01",version:3,payload:emptyMonthlyCashPayload("2026-11-01","2026-12-07"),assessment_date:"2026-12-07",saved_at:"2026-12-07T12:00:00Z"};}
test("monthly PDF filenames cannot inject headers or path components",()=>{
  const s=snapshot();s.property.name='../Rental"\r\nX-Injected: bad/ name';
  assert.match(monthlyCashPdfFilename(s),/^first-lithonia-[a-z0-9-]+-2026-11-v3\.pdf$/);
  assert.ok(!monthlyCashPdfFilename(s).includes("\r"));assert.ok(!monthlyCashPdfFilename(s).includes("/"));
  assert.equal(monthlyCashPdfMoney(-0),"$0.00");
});
test("a saved incomplete revision produces a valid PDF with the original month, revision and saved date",async()=>{
  const s=snapshot(),bytes=await buildMonthlyCashPdf(s),pdf=await PDFDocument.load(bytes);
  assert.ok(bytes.length>3000);assert.ok(pdf.getPageCount()>=3);
  assert.equal(pdf.getTitle(),"Example rental - November 2026 cash report");
  assert.match(pdf.getSubject()||"",/revision 3/);assert.equal(pdf.getCreationDate()?.toISOString(),s.saved_at.replace("Z",".000Z"));
  for(const page of pdf.getPages()){assert.equal(page.getWidth(),612);assert.equal(page.getHeight(),792);}
});
test("long saved details, Unicode and large cost tables paginate into valid report pages",async()=>{
  const s=snapshot();s.property.name="Example long property name with a complete saved identity preserved in every revision";
  s.payload.notes="A detailed coordinator note with café, curly quotes “example”, an em dash — and a symbol 😀.\n".repeat(65);
  s.payload.expenses=Array.from({length:28},(_,i)=>({id:`line-${i}`,group:i%2?"operating":"obligation",label:`Example expense ${i+1} with a longer label for pagination`,category:"Example category",amount_due:100,cash_paid:80,unpaid_due:20,source_type:"manual",source_id:null,source_reference:"User-entered example",notes:i===0?"A saved detail note. ".repeat(180):""}));
  const bytes=await buildMonthlyCashPdf(s),pdf=await PDFDocument.load(bytes);assert.ok(pdf.getPageCount()>=5);
  assert.equal(pdf.getTitle(),`${s.property.name} - November 2026 cash report`);
});
test("a full income ledger with payments, refunds and earned-only adjustments paginates",async()=>{
  const s=snapshot();
  s.payload.income_entries=Array.from({length:200},(_,i)=>({id:`income-${i}`,kind:i%3===0?"refund":i%3===1?"payment":"earned",date:"2026-11-15",amount:i%3===2?-25:100,earned_amount:i%3===2?null:50,channel:"direct",reference:`Example transaction ${i+1} with a longer saved reference for wrapping`,counterparty:"Example guest",notes:""}));
  const pdf=await PDFDocument.load(await buildMonthlyCashPdf(s));
  assert.ok(pdf.getPageCount()>=10);
  for(const page of pdf.getPages()){assert.equal(page.getWidth(),612);assert.equal(page.getHeight(),792);}
});
