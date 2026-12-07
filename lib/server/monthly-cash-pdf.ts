import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { CashExpenseLine, MonthlyCashSnapshot } from "../monthly-cash-types";
import { calculateMonthlyCash } from "../monthly-cash";

const C = { navy: rgb(.063,.141,.227), blue: rgb(0,.29,.678), orange: rgb(1,.459,.122), muted: rgb(.37,.43,.51), line: rgb(.82,.86,.90), pale: rgb(.95,.97,.99), white: rgb(1,1,1), warning: rgb(.48,.29,.08) };
const W=612,H=792,M=44,BOTTOM=58,CONTENT=W-M*2;
const usd=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
export const monthlyCashPdfMoney=(value:number|null)=>value===null?"Not entered":usd.format(value===0?0:value);
export function monthlyCashPdfFilename(snapshot: Pick<MonthlyCashSnapshot,"property"|"month"|"version">) {
  const property=snapshot.property.name.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60)||"property";
  return `first-lithonia-${property}-${snapshot.month.slice(0,7)}-v${snapshot.version}.pdf`;
}
function monthName(month:string){return new Date(`${month.slice(0,7)}-01T12:00:00Z`).toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"});}
function savedDate(value:string){const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString("en-US",{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}):value;}

type Fonts={regular:PDFFont;bold:PDFFont};
class ReportFlow {
  page!:PDFPage;y=0;unsupported=0;private valid:Set<number>;
  constructor(readonly doc:PDFDocument,readonly fonts:Fonts,readonly snapshot:MonthlyCashSnapshot,readonly logo:PDFImage|null){const bold=new Set(fonts.bold.getCharacterSet());this.valid=new Set(fonts.regular.getCharacterSet().filter(c=>bold.has(c)));this.addPage();}
  text(value:string){return Array.from(value.replace(/[\u2010-\u2015\u2212]/g,"-").replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/\u00a0/g," ").replace(/[\u2022\u25cf]/g,"-").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"")).map(c=>{if(c==="\n"||this.valid.has(c.codePointAt(0)!))return c;this.unsupported++;return "?";}).join("");}
  width(value:string,size:number,bold=false){return (bold?this.fonts.bold:this.fonts.regular).widthOfTextAtSize(value,size);}
  draw(value:string,x:number,y:number,size=9.5,bold=false,color=C.navy){this.page.drawText(this.text(value),{x,y,size,font:bold?this.fonts.bold:this.fonts.regular,color});}
  right(value:string,x:number,y:number,size=9.5,bold=false,color=C.navy){const clean=this.text(value);this.page.drawText(clean,{x:x-this.width(clean,size,bold),y,size,font:bold?this.fonts.bold:this.fonts.regular,color});}
  wrap(value:string,width:number,size=9.5,bold=false){const result:string[]=[];for(const para of this.text(value).split("\n")){if(!para.trim()){result.push("");continue;}let line="";for(const word of para.split(/\s+/)){if(this.width(word,size,bold)>width){if(line){result.push(line);line="";}let piece="";for(const c of word){if(piece&&this.width(piece+c,size,bold)>width){result.push(piece);piece=c;}else piece+=c;}line=piece;}else if(line&&this.width(`${line} ${word}`,size,bold)>width){result.push(line);line=word;}else line=line?`${line} ${word}`:word;}if(line)result.push(line);}return result;}
  addPage(){
    const first=this.doc.getPageCount()===0;
    this.page=this.doc.addPage([W,H]);
    this.page.drawRectangle({x:0,y:H-5,width:W,height:5,color:C.blue});
    if(first){
      if(this.logo)this.page.drawImage(this.logo,{x:M,y:714,width:238,height:53.55});
      else this.draw("FIRST LITHONIA PROPERTIES",M,741,17,true,C.blue);
      this.right("MONTHLY CASH REPORT",W-M,752,9,true,C.blue);
      this.right(`Saved revision ${this.snapshot.version}`,W-M,737,8,false,C.muted);
      const title=this.wrap(this.snapshot.property.name,CONTENT,24,true);
      title.forEach((line,i)=>this.draw(line,M,685-i*28,24,true));
      const monthY=685-title.length*28+6;
      this.draw(monthName(this.snapshot.month),M,monthY,12,false,C.muted);
      this.right(`As of ${this.snapshot.payload.as_of_date}`,W-M,monthY+1,9,false,C.muted);
      const ruleY=monthY-17;
      this.page.drawLine({start:{x:M,y:ruleY},end:{x:W-M,y:ruleY},thickness:1,color:C.line});
      this.y=ruleY-20;
    }else{
      if(this.logo)this.page.drawImage(this.logo,{x:M,y:738,width:150,height:33.75});
      else this.draw("FIRST LITHONIA PROPERTIES",M,753,10,true,C.blue);
      const label=this.wrap(`${this.snapshot.property.name} | ${monthName(this.snapshot.month)}`,350,9,true);
      const shown=label.slice(0,2);
      if(label.length>2)shown[1]=shown[1].slice(0,-3)+"...";
      shown.forEach((line,i)=>this.right(line,W-M,759-i*12,9,true));
      this.right(`Monthly cash report - revision ${this.snapshot.version}`,W-M,shown.length>1?734:744,8,false,C.muted);
      this.page.drawLine({start:{x:M,y:727},end:{x:W-M,y:727},thickness:1,color:C.line});
      this.y=706;
    }
  }
  ensure(height:number){if(this.y-height<BOTTOM)this.addPage();}
  section(title:string,minContent=25){this.ensure(40+minContent);this.page.drawRectangle({x:M,y:this.y-23,width:CONTENT,height:27,color:C.pale});this.page.drawRectangle({x:M,y:this.y-23,width:3,height:27,color:C.orange});this.draw(title,M+12,this.y-14,11,true,C.blue);this.y-=40;}
  paragraph(text:string,size=9.2,color=C.muted){for(const line of this.wrap(text,CONTENT,size)){this.ensure(size*1.5+1);if(line)this.draw(line,M,this.y,size,false,color);this.y-=size*1.5;}this.y-=8;}
  row(label:string,value:number|null,detail="",emphasis=false){const lines=this.wrap(label,CONTENT-155,9.5,emphasis),details=detail?this.wrap(detail,CONTENT-8,8.1):[];const height=Math.max(22,lines.length*13)+details.length*11+5;this.ensure(height);if(emphasis)this.page.drawRectangle({x:M,y:this.y-height+6,width:CONTENT,height:height,color:C.pale});for(let i=0;i<lines.length;i++)this.draw(lines[i],M+(emphasis?6:0),this.y-i*13,9.5,emphasis);this.right(monthlyCashPdfMoney(value),W-M-(emphasis?6:0),this.y,10,emphasis,value!==null&&value<0?C.warning:C.navy);let yy=this.y-Math.max(17,lines.length*13);for(const line of details){this.draw(line,M+6,yy,8.1,false,C.muted);yy-=11;}this.y-=height;}
  note(title:string,text:string){if(!text.trim())return;this.ensure(40);this.draw(title,M,this.y,9,true);this.y-=15;this.paragraph(text,9.1,C.navy);}
  cards(items:{label:string;value:string;detail:string}[]){this.ensure(184);const gap=12,cardW=(CONTENT-gap)/2,height=80;for(let i=0;i<items.length;i++){const col=i%2,row=Math.floor(i/2),x=M+col*(cardW+gap),top=this.y-row*(height+gap);this.page.drawRectangle({x,y:top-height,width:cardW,height,color:C.pale,borderColor:C.line,borderWidth:.5});this.page.drawRectangle({x,y:top-3,width:cardW,height:3,color:C.orange});this.draw(items[i].label,x+12,top-20,8.5,true,C.blue);let size=19;const value=this.text(items[i].value);while(size>11&&this.width(value,size,true)>cardW-24)size--;this.draw(value,x+12,top-45,size,true);const detail=this.wrap(items[i].detail,cardW-24,7.9);for(let j=0;j<Math.min(2,detail.length);j++)this.draw(detail[j],x+12,top-60-j*10,7.9,false,C.muted);}this.y-=height*2+gap+19;}
  table(headers:string[],rows:string[][],widths:number[]){
    let headerNeeded=true;
    const size=8.4,leading=11.4,padding=7,moneyStart=headers[1]==="Amount due"?1:headers[2]==="Cash movement"?2:-1;
    const header=()=>{
      this.ensure(42);
      this.page.drawRectangle({x:M,y:this.y-23,width:CONTENT,height:25,color:C.blue});
      let x=M;
      headers.forEach((h,i)=>{this.draw(h,x+padding,this.y-14,8,true,C.white);x+=widths[i];});
      this.y-=26;headerNeeded=false;
    };
    for(let r=0;r<rows.length;r++){
      const cells=rows[r].map((c,i)=>moneyStart>=0&&i>=moneyStart?[this.text(c)]:this.wrap(c,widths[i]-padding*2,size,i===0));
      let offset=0;const total=Math.max(1,...cells.map(c=>c.length));
      // Keep ordinary rows together; only a row taller than a full page is split.
      const fullHeight=total*leading+padding*2;
      if(fullHeight<=706-BOTTOM-26&&this.y-(headerNeeded?26:0)-fullHeight<BOTTOM){this.addPage();headerNeeded=true;}
      while(offset<total){
        if(headerNeeded)header();
        const available=Math.floor((this.y-BOTTOM-padding*2)/leading);
        if(available<1){this.addPage();headerNeeded=true;continue;}
        const count=Math.min(total-offset,available),height=count*leading+padding*2;
        this.page.drawRectangle({x:M,y:this.y-height,width:CONTENT,height,color:r%2===0?C.pale:C.white});
        let x=M;
        for(let c=0;c<cells.length;c++){
          for(let n=0;n<count;n++){
            const line=cells[c][offset+n];
            if(!line)continue;
            const baseline=this.y-padding-size-n*leading;
            if(moneyStart>=0&&c>=moneyStart){
              let valueSize=size;
              while(valueSize>6.2&&this.width(line,valueSize)>widths[c]-padding*2)valueSize-=.2;
              this.right(line,x+widths[c]-padding,baseline,valueSize);
            }else this.draw(line,x+padding,baseline,size,c===0&&offset+n===0);
          }
          x+=widths[c];
        }
        this.page.drawLine({start:{x:M,y:this.y-height},end:{x:W-M,y:this.y-height},color:C.line,thickness:.5});
        this.y-=height;offset+=count;
        if(offset<total){this.addPage();headerNeeded=true;}
      }
    }
    this.y-=17;
  }
  footers(){const pages=this.doc.getPages();pages.forEach((page,i)=>{page.drawLine({start:{x:M,y:44},end:{x:W-M,y:44},thickness:.5,color:C.line});const label=`First Lithonia Properties | Private property report | Revision ${this.snapshot.version}`;page.drawText(this.text(label),{x:M,y:29,size:7,font:this.fonts.regular,color:C.muted});const count=`${i+1} / ${pages.length}`;page.drawText(count,{x:W-M-this.fonts.regular.widthOfTextAtSize(count,7),y:29,size:7,font:this.fonts.regular,color:C.muted});});}
}

async function fontsFor(doc:PDFDocument):Promise<Fonts>{
  try{doc.registerFontkit(fontkit);const [regular,bold]=await Promise.all([readFile(path.join(process.cwd(),"public/fonts/poppins-pdf-400.ttf")),readFile(path.join(process.cwd(),"public/fonts/poppins-pdf-700.ttf"))]);return {regular:await doc.embedFont(regular,{subset:true}),bold:await doc.embedFont(bold,{subset:true})};}
  catch{return {regular:await doc.embedFont(StandardFonts.Helvetica),bold:await doc.embedFont(StandardFonts.HelveticaBold)};}
}

/** Builds an immutable saved revision. Live property fields or today's date are never substituted. */
export async function buildMonthlyCashPdf(snapshot:MonthlyCashSnapshot):Promise<Uint8Array>{
  const doc=await PDFDocument.create();doc.setTitle(`${snapshot.property.name} - ${monthName(snapshot.month)} cash report`);doc.setAuthor("First Lithonia Properties");doc.setSubject(`Monthly cash results, saved revision ${snapshot.version}`);doc.setCreator("First Lithonia Properties property workspace");
  const saved=new Date(snapshot.saved_at);if(Number.isFinite(saved.getTime())){doc.setCreationDate(saved);doc.setModificationDate(saved);}
  const fonts=await fontsFor(doc);let logo:PDFImage|null=null;try{logo=await doc.embedPng(await readFile(path.join(process.cwd(),"public/brand/first-lithonia-properties.png")));}catch{/* The company wordmark remains in the header if the image is unavailable. */}
  const f=new ReportFlow(doc,fonts,snapshot,logo),p=snapshot.payload,c=calculateMonthlyCash(p,snapshot.month,snapshot.assessment_date);
  const status=c.ready_for_distribution?"REVIEWED CASH POSITION":c.period_closed?"DRAFT - REVIEW INCOMPLETE":"INTERIM / OPEN PERIOD";
  f.paragraph(`${status} | Saved ${savedDate(snapshot.saved_at)} (Atlanta time). All figures USD. This PDF preserves revision ${snapshot.version} and the assessment date ${snapshot.assessment_date}.`,8.5,c.ready_for_distribution?C.blue:C.warning);
  f.cards([
    {label:"NET RENTAL CASH COLLECTED",value:monthlyCashPdfMoney(c.cash_collected),detail:`Income earned: ${monthlyCashPdfMoney(c.income_earned)}`},
    {label:"OPERATING CASH PAID",value:monthlyCashPdfMoney(c.operating_paid),detail:`Reserve funding: ${monthlyCashPdfMoney(p.reserve_funded)}`},
    {label:"ADDITIONAL OWNER CASH REQUIRED",value:monthlyCashPdfMoney(c.additional_owner_cash_required),detail:`Owner cash already added: ${monthlyCashPdfMoney(p.owner_contributions)}`},
    {label:"POTENTIAL DISTRIBUTION",value:c.distributable_cash===null?"Needs review":monthlyCashPdfMoney(c.distributable_cash),detail:`After recorded obligations: ${monthlyCashPdfMoney(c.cash_after_obligations)}`},
  ]);
  f.section("1. Income earned and cash collected");
  f.row("Rental income earned in this report month",c.income_earned);
  f.row("Net rental cash recorded as collected",c.cash_collected);
  f.paragraph("Earned income and collections are separate measures. Inquiries, calendar reservations and future stays are not evidence of money received. Collection timing can relate to a different service month; the difference is not automatically an unpaid receivable.");
  f.paragraph("Payments add cash, refunds subtract cash, and earned-only adjustments affect income without moving cash. Only the portion allocated to this month is recognized as earned. Do not repeat an earned amount already allocated to a payment or refund.",8.5);
  f.paragraph("Use amounts matching the settlement record. Do not enter a fee or refund again if it is already deducted from a recorded net payout; explain the netting in the saved reference or notes. An unknown earned allocation remains unentered, not zero.",8.5);
  f.note("Income and collection notes",p.income_notes);

  f.section("2. Operating costs and required payments");
  f.row("Operating costs paid in cash",c.operating_paid);
  f.row("Property obligations paid in cash",c.obligation_paid,"Includes separately entered mortgage/debt service, HOA, taxes, insurance, licenses and other required payments.");
  f.row("Total cash paid for costs and obligations",c.total_paid,"Reserve transfers and owner distributions are shown separately.",true);
  f.row("Recorded cost / obligation amount due",c.amount_due);
  f.row("Unpaid commitments still requiring cash",c.unpaid_due,"Unpaid amounts are entered explicitly. A prior-period invoice payment is not counted again as a new bill.");
  if(c.total_paid===null||c.amount_due===null||c.unpaid_due===null)f.paragraph(`Known partial amounts only: cash paid ${monthlyCashPdfMoney(c.known_total_paid)}; amount due ${monthlyCashPdfMoney(c.known_amount_due)}; unpaid commitments ${monthlyCashPdfMoney(c.known_unpaid_due)}. Missing amounts remain unknown.`,8.5,C.warning);

  f.section("3. Reserve funding");
  f.row("Opening designated reserve balance",p.reserve_opening);
  f.row("Reserve funding target for the month",p.reserve_target);
  f.row("Cash actually transferred into reserves",p.reserve_funded);
  f.row("Reserve cash withdrawn into operations",p.reserve_withdrawn);
  f.row("Calculated closing reserve balance",c.reserve_closing,"Opening reserves + actual funding - withdrawals.",true);
  f.row("Remaining monthly reserve funding gap",c.reserve_gap,"Target less actual funding, floored at zero. Only the unfunded gap is held back again; actual funding has already left operating cash.");
  f.paragraph("Annual rate equivalents are planning inputs, not proof that cash was paid or reserves were funded. Escrow-funded charges and amounts already entered elsewhere must not be counted twice.");
  f.note("Reserve notes",p.reserve_notes);

  f.section("4. Owner support and remaining cash");
  f.row("Opening unrestricted operating cash",p.opening_cash);
  f.row("Plus: net rental cash collected",c.cash_collected);
  f.row("Plus: actual owner contributions",p.owner_contributions,"Include bills the owner paid directly, with the same payment also recorded as a cost below. The offset preserves the bank balance while showing owner support.");
  f.row("Plus: reserve withdrawals to operations",p.reserve_withdrawn,"If a reserve account paid a cost directly, record the reserve withdrawal and the matching cost payment. Do not record an extra operating-bank transfer.");
  f.row("Less: costs and obligations paid",c.total_paid);
  f.row("Less: actual reserve funding",p.reserve_funded);
  f.row("Less: owner distributions already paid",p.owner_distributions);
  f.row("Calculated closing unrestricted cash",c.closing_cash,"Opening cash + receipts and funding - recorded cash outflows.",true);
  f.row("Reported closing unrestricted bank cash",p.reported_closing_cash);
  f.row("Bank reconciliation difference",c.bank_difference,"Reported closing cash less calculated closing cash. Zero is required for a reviewed distribution figure.");
  f.row("Less: unpaid recorded commitments",c.unpaid_due);
  f.row("Less: unfunded reserve target",c.reserve_gap);
  f.row("Less: minimum operating cash buffer",p.minimum_cash_buffer);
  f.row("Cash after recorded obligations and buffer",c.cash_after_obligations,"A negative amount is an uncovered cash need, not a loss calculation.",true);
  f.row("Additional owner cash still required",c.additional_owner_cash_required,"The remaining gap after owner contributions already recorded.");
  f.row("Total owner support for the month",c.total_owner_support,"Actual owner contributions plus the remaining cash gap. Use this alongside actual contributions when comparing months.");
  f.row("Potential additional distribution",c.distributable_cash,c.ready_for_distribution?"Based on the recorded figures and completed review checks. Unrecorded obligations are outside this calculation.":"Withheld until the report period is closed, required figures and reviews are complete, reserves are valid, and the bank balance reconciles.",true);
  f.paragraph("Cash available is a cash measure, not a profit calculation. Owner contributions and reserve withdrawals increase operating cash but are not rental income.",8.5);
  f.note("Owner cash notes",p.owner_cash_notes);

  f.section("5. Review status and coordinator notes",70);
  const checks:[string,boolean][]=[["Income and collection figures reviewed",p.income_complete],["Operating costs reviewed",p.costs_complete],["All property obligations reviewed",p.obligations_complete],["Reserve balances and transfers reviewed",p.reserves_complete],["Unrestricted bank cash reconciled",p.bank_reconciled],["Full report month closed",c.period_closed]];
  f.table(["Review item","Status"],checks.map(([label,done])=>[label,done?"Confirmed":"Needs review"]),[CONTENT-130,130]);
  if(c.issues.length){f.note("Items to resolve before relying on a distribution figure",c.issues.map((issue,i)=>`${i+1}. ${issue}`).join("\n"));}
  f.note("Coordinator report notes",p.notes);
  f.paragraph("Coverage: this report reflects only the figures, sources and confirmations saved in this revision. Unknown amounts are never treated as confirmed zero. It does not move money or authorize a distribution.",8.5);

  f.section("Appendix A: payments, refunds and earned income",95);
  const entries=p.income_entries;
  if(!entries.length)f.paragraph("No income transactions have been entered. An empty ledger is unknown until income coverage is explicitly confirmed; a confirmed empty ledger represents zero.");
  else f.table(["Date","Entry / reference","Cash movement","Earned this month"],entries.map(entry=>{
    const cash=entry.kind==="earned"?0:entry.kind==="refund"?-entry.amount:entry.amount;
    const earned=entry.kind==="earned"?entry.amount:entry.earned_amount===null?null:entry.kind==="refund"?-entry.earned_amount:entry.earned_amount;
    return [entry.date,`${entry.kind==="earned"?"Earned-only adjustment":entry.kind==="refund"?"Refund":"Payment"} | ${entry.channel}${entry.counterparty?`\n${entry.counterparty}`:""}${entry.reference?`\nReference: ${entry.reference}`:""}`,monthlyCashPdfMoney(cash),monthlyCashPdfMoney(earned)];
  }),[75,215,117,117]);
  for(const entry of entries){if(entry.notes.trim())f.note(`${entry.date} - ${entry.reference||entry.counterparty||entry.kind}`,entry.notes);}

  f.section("Appendix B: saved cost and obligation detail",100);
  const rows=p.expenses;
  if(!rows.length)f.paragraph("No cost or obligation lines have been entered. Review confirmations determine whether an empty group represents a confirmed zero or incomplete coverage.");
  else f.table(["Cost / obligation","Amount due","Cash paid","Unpaid due"],rows.map((line:CashExpenseLine)=>[`${line.group==="operating"?"Operating":"Obligation"} | ${line.label}\n${line.category||"Category not entered"}${line.source_reference?`\nSource: ${line.source_reference}`:""}`,monthlyCashPdfMoney(line.amount_due),monthlyCashPdfMoney(line.cash_paid),monthlyCashPdfMoney(line.unpaid_due)]),[239,95,95,95]);
  for(const line of rows){if(line.notes.trim())f.note(`${line.label} - saved note`,line.notes);}
  f.section("Report identity");
  f.paragraph(`${snapshot.property.name}${snapshot.property.location?`\n${snapshot.property.location}`:""}\n${[snapshot.property.county,snapshot.property.state].filter(Boolean).join(", ")}\nReport reference: ${snapshot.report_id}\nReport month: ${snapshot.month.slice(0,7)} | Revision: ${snapshot.version}\nAs-of date: ${p.as_of_date} | Assessment date: ${snapshot.assessment_date}\nSaved: ${savedDate(snapshot.saved_at)} (Atlanta time)${p.prepared_by?`\nPrepared by: ${p.prepared_by}`:""}`,8.5);
  if(f.unsupported)f.paragraph("Some unsupported symbols were replaced with question marks. Refer to the saved report in the workspace for exact original text.",8,C.warning);
  f.footers();
  return doc.save();
}
