"use client";
import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, BriefcaseBusiness, MessageSquareText, Paperclip, RefreshCw, Settings2, Sparkles } from "lucide-react";
import type { CommunicationsData } from "@/lib/communications-types";
import CommunicationsSales from "./communications-sales";
import CommunicationsGuest from "./communications-guest";
import CommunicationsSettings from "./communications-settings";
import ResourceLibrary from "./communication-resources";
import { CommunicationDialog, type CommunicationApi } from "./communication-ui";

export default function CommunicationsDashboard({mode,api}:{mode:"live"|"demo";api:CommunicationApi}) {
  const [data,setData]=useState<CommunicationsData|null>(null),[error,setError]=useState(""),[refreshing,setRefreshing]=useState(false);
  const [section,setSection]=useState<"sales"|"guest">("sales"),[settings,setSettings]=useState(false),[resources,setResources]=useState(false);
  const refresh=useCallback(async()=>{const result=await api("/api/communications");setData(result);setError("");},[api]);
  useEffect(()=>{if(mode!=="live")return;let cancelled=false;api("/api/communications").then(result=>{if(!cancelled){setData(result);setError("");}}).catch(e=>{if(!cancelled)setError(e.message);});return()=>{cancelled=true;};},[api,mode]);
  async function reload(){setRefreshing(true);try{await refresh();}catch(e){setError((e as Error).message);}finally{setRefreshing(false);}}
  if(mode==="demo")return <section className="card flp-panel"><img src="/brand/first-lithonia-properties.svg" width={400} height={90} alt="First Lithonia Properties"/><h2>Your communications workspace</h2><p>Sign in to manage prospects, cadence drafts, response performance, and guest playbooks. Live communications stay in your private account.</p></section>;
  if(!data)return <section className="card flp-panel" role="status">{error?<><p className="flp-error" role="alert">{error}</p><button type="button" className="button" onClick={reload}>Try again</button></>:"Opening your communications workspace…"}</section>;
  return <div className="flp-communications"><section className="flp-workspace-heading"><div className="flp-purpose"><Sparkles size={20}/><span>FIRST LITHONIA PROPERTIES <small>Good conversations become lasting relationships.</small></span></div><div className="flp-actions"><button className="button" type="button" onClick={()=>setResources(true)}><Paperclip size={15}/>Attachments</button><button className="icon-button flp-connection-settings" type="button" onClick={()=>setSettings(true)} aria-label="Communication settings and connection setup" title="Brand, voice & connection setup"><Settings2 size={19}/></button><button className="icon-button flp-refresh" type="button" onClick={reload} disabled={refreshing} aria-label="Refresh communications"><RefreshCw size={18} className={refreshing?"spin":""}/></button></div></section>
    <nav className="flp-primary-sections" aria-label="Communications sections"><button type="button" className={section==="sales"?"active":""} aria-pressed={section==="sales"} onClick={()=>setSection("sales")}><BriefcaseBusiness size={20}/><span>Sales outreach<small>Build your housing partner network</small></span><ArrowUpRight size={17}/></button><button type="button" className={section==="guest"?"active":""} aria-pressed={section==="guest"} onClick={()=>setSection("guest")}><MessageSquareText size={20}/><span>Guest & platform responses<small>Messages, guest reviews & platform support</small></span><ArrowUpRight size={17}/></button></nav>
    {error?<p className="flp-error" role="alert">{error}</p>:null}{section==="sales"?<CommunicationsSales data={data} api={api} onRefresh={refresh} onOpenSettings={()=>setSettings(true)} onOpenResources={()=>setResources(true)}/>:<CommunicationsGuest data={data} api={api} onRefresh={refresh} onOpenSettings={()=>setSettings(true)}/>}
    {settings?<CommunicationsSettings data={data} api={api} onRefresh={refresh} onClose={()=>setSettings(false)}/>:null}
    {resources?<CommunicationDialog title="Attachment library" onClose={()=>setResources(false)}><ResourceLibrary resources={data.resources} api={api} onRefresh={refresh}/></CommunicationDialog>:null}
  </div>;
}
