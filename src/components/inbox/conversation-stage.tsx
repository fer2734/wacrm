"use client";
import {MonthEdit,RegisterCallButton,useMonths,refKey,stageError} from "@/components/inbox/sales-month";
import {stageSaved} from "@/lib/inbox/stage-note";
import {useStageNote} from "@/components/inbox/stage-note-dialog";
import {loadStageCatalog} from "@/lib/inbox/stage-catalog";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useCan } from "@/hooks/use-can";
import {useAuth} from "@/hooks/use-auth";
import type { PipelineStage } from "@/types";

export function ConversationStage({ contactId,conversationId, reviewEnabled=true }: { contactId?:string;conversationId: string; reviewEnabled?: boolean }) {
 const {ask,dialog}=useStageNote(conversationId);
 const t=useTranslations("SalesFunnel");
 const instanceId=useId();
 const supabase=useMemo(()=>createClient(),[]);
 const monthMap=useMonths();
 const canEdit=useCan("send-messages");
 const {accountId,user}=useAuth();
 const [stages,setStages]=useState<PipelineStage[]>([]);
 const [stageId,setStageId]=useState("");
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [failed,setFailed]=useState(false);
 const [retry,setRetry]=useState(0);
 const load=useCallback(async()=>{
  if(!accountId||!user?.id)throw Error("No session");
  const [catalog,dealResult]=await Promise.all([
   loadStageCatalog(accountId,user.id),
   supabase.from("deals").select("stage_id,pipeline_id,stage_reviewed_at").eq("conversation_id",conversationId).order("created_at").limit(1),
  ]);
  return {catalog,dealResult};
 },[supabase,conversationId,accountId,user?.id]);
 useEffect(()=>{
  let cancelled=false,busy=false,dirty=false;let request=0,lastStarted=0;let eventTimer:ReturnType<typeof setTimeout>|undefined;let retryTimer:ReturnType<typeof setTimeout>|undefined;
  const sync=async(attempt=0)=>{
   if(cancelled)return;if(busy){dirty=true;return;}busy=true;lastStarted=Date.now();
   if(retryTimer)clearTimeout(retryTimer);
   const ticket=++request;
   try {
    const {catalog,dealResult}=await load();
    if(cancelled||ticket!==request)return;

    if(dealResult.error)throw dealResult.error;
    const deal=dealResult.data?.[0];
    setStages(catalog.filter(s=>s.pipeline_id===deal?.pipeline_id));
    setStageId(deal?.stage_id??"");setFailed(false);
   }catch{if(!cancelled&&ticket===request){if(attempt===0){retryTimer=setTimeout(()=>void sync(1),3000+Math.random()*2000);}else setFailed(true);}}
   finally{busy=false;if(!cancelled&&ticket===request)setLoading(false);if(dirty&&!cancelled){dirty=false;if(retryTimer)clearTimeout(retryTimer);retryTimer=setTimeout(()=>void sync(),3000);}}
  };
  const refresh=()=>{if(document.visibilityState!=="visible"||eventTimer)return;eventTimer=setTimeout(()=>{eventTimer=undefined;void sync();},Math.max(300,5000-(Date.now()-lastStarted)));};
  void sync();
  // Use the existing scoped broadcast signal; fallback is deliberately slow.
  const changed=(event:Event)=>{const t=(event as CustomEvent).detail?.table;if(["*","deals","contact_stage_history","conversation_archives","pipeline_stages"].includes(t))refresh();};
  window.addEventListener("wacrm:cache-change",changed);
  const timer=window.setInterval(()=>{refresh();},120000);
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("wacrm:sales-stage-changed",refresh);
  window.addEventListener("wacrm:conversation-archive-changed",refresh);
  return()=>{cancelled=true;if(eventTimer)clearTimeout(eventTimer);if(retryTimer)clearTimeout(retryTimer);clearInterval(timer);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("wacrm:sales-stage-changed",refresh);window.removeEventListener("wacrm:conversation-archive-changed",refresh);window.removeEventListener("wacrm:cache-change",changed);};
 },[load,supabase,conversationId,instanceId,reviewEnabled,retry]);
 async function changeStage(next:string){
  if(!next||saving||!canEdit)return;
  const chosenStage=stages.find(s=>s.id===next)?.name;const reason=await ask(chosenStage);if(reason===null)return;setSaving(true);
  try {
   const {error}=reason?await supabase.rpc("valle_stage_note",{p_stage:next,p_note:reason,p_conversation:conversationId}):await supabase.rpc("set_conversation_stage",{p_conversation_id:conversationId,p_stage_id:next});
   if(error)throw error;
   setStageId(next);
   if(reason)window.dispatchEvent(new Event("wacrm:contact-notes-changed"));
   window.dispatchEvent(new Event("wacrm:sales-stage-changed"));
   stageSaved(chosenStage,t("saved"));
  }catch(e){toast.error(stageError(e));}
  finally{setSaving(false);}
 }
 return <div className="crm-stage-row shrink-0 border-b border-border bg-card px-2 py-0.5">{dialog}
  <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 gap-y-0.5">
   <label htmlFor={`sales-stage-${conversationId}`} className="flex shrink-0 items-center gap-1 text-xs font-medium text-foreground">Etapa</label>
   <div className="col-span-2 flex min-w-0 items-center gap-1 lg:col-span-1">
   {(loading||saving)&&<Loader2 className="size-4 shrink-0 animate-spin" aria-label={t("saving")}/>}
   <select id={`sales-stage-${conversationId}`} value={stageId} disabled={!canEdit||loading||saving||failed||!stages.length} onChange={e=>void changeStage(e.target.value)} className="crm-compact-action h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
    {!stageId&&<option value="" disabled>{loading?t("loading"):t("chooseStage")}</option>}
    {stages.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
   </select>
   </div>
   {contactId&&<><div className="col-span-2 flex min-w-0 justify-start py-0.5 lg:col-span-full lg:row-start-2 lg:justify-end"><MonthEdit k={refKey(contactId)} m={monthMap[refKey(contactId)]} disabled={!canEdit} showCall={false}/></div><RegisterCallButton k={refKey(contactId)} disabled={!canEdit} withLabel mobileLabel className="justify-self-end lg:col-start-3 lg:row-start-1"/></>}
  </div>
  {failed&&<p role="alert" className="text-center text-xs">{t("loadFailed")} <button type="button" className="underline text-primary" onClick={()=>{setFailed(false);setLoading(true);setRetry(n=>n+1);}}>Reintentar</button></p>}
 </div>;
}
