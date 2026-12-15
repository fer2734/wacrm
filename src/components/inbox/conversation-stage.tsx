"use client";
import {loadStageCatalog} from "@/lib/inbox/stage-catalog";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { GitBranch, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useCan } from "@/hooks/use-can";
import {useAuth} from "@/hooks/use-auth";
import { needsStageReview } from "@/lib/flows/stage-review";
import {CommercialObjections} from "./commercial-objections";
import type { PipelineStage } from "@/types";

export function ConversationStage({ conversationId, reviewEnabled=true }: { conversationId: string; reviewEnabled?: boolean }) {
 const t=useTranslations("SalesFunnel");
 const instanceId=useId();
 const supabase=useMemo(()=>createClient(),[]);
 const canEdit=useCan("send-messages");
 const {accountId,user}=useAuth();
 const [stages,setStages]=useState<PipelineStage[]>([]);
 const [stageId,setStageId]=useState("");
 const [reviewedAt,setReviewedAt]=useState<string|null>(null);
 const [archiveState,setArchiveState]=useState<{id:string;archived:boolean}|null>(null);
 const [now,setNow]=useState(()=>Date.now());
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [failed,setFailed]=useState(false);
 const [retry,setRetry]=useState(0);
 const load=useCallback(async()=>{
  if(!accountId||!user?.id)throw Error("No session");
  const [catalog,dealResult,archiveResult]=await Promise.all([
   loadStageCatalog(accountId,user.id),
   supabase.from("deals").select("stage_id,pipeline_id,stage_reviewed_at").eq("conversation_id",conversationId).order("created_at").limit(1),
   supabase.from("conversation_archives").select("conversation_id").eq("conversation_id",conversationId).limit(1)
  ]);
  return {catalog,dealResult,archiveResult};
 },[supabase,conversationId,accountId,user?.id]);
 useEffect(()=>{
  let cancelled=false;let request=0;let retryTimer:ReturnType<typeof setTimeout>|undefined;
  const sync=async(attempt=0)=>{
   if(retryTimer)clearTimeout(retryTimer);
   const ticket=++request;
   try {
    const {catalog,dealResult,archiveResult}=await load();
    if(cancelled||ticket!==request)return;
    setArchiveState(archiveResult.error?null:{id:conversationId,archived:!!archiveResult.data?.length});
    if(dealResult.error)throw dealResult.error;
    const deal=dealResult.data?.[0];
    setStages(catalog.filter(s=>s.pipeline_id===deal?.pipeline_id));
    setStageId(deal?.stage_id??"");setReviewedAt(deal?.stage_reviewed_at??null);setFailed(false);setNow(Date.now());
   }catch{if(!cancelled&&ticket===request){if(attempt===0){retryTimer=setTimeout(()=>void sync(1),500);}else setFailed(true);}}
   finally{if(!cancelled&&ticket===request)setLoading(false);}
  };
  const refresh=()=>{if(document.visibilityState==="visible")void sync();};
  void sync();
  // The open conversation and its context menu can render this control simultaneously.
  // A shared channel topic would attempt to register listeners on an already-subscribed channel.
  const channel=reviewEnabled?supabase.channel("chat-stage-"+conversationId+"-"+instanceId):null;
  if(channel){try{channel.on("postgres_changes",{event:"*",schema:"public",table:"deals",filter:"conversation_id=eq."+conversationId},refresh).subscribe();}catch(error){console.warn("Stage realtime unavailable; polling remains active",error);}}

  const timer=window.setInterval(()=>{setNow(Date.now());refresh();},60000);
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("wacrm:sales-stage-changed",refresh);
  window.addEventListener("wacrm:conversation-archive-changed",refresh);
  return()=>{cancelled=true;if(retryTimer)clearTimeout(retryTimer);clearInterval(timer);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("wacrm:sales-stage-changed",refresh);window.removeEventListener("wacrm:conversation-archive-changed",refresh);if(channel)void supabase.removeChannel(channel);};
 },[load,supabase,conversationId,instanceId,reviewEnabled,retry]);
 const due=reviewEnabled&&canEdit&&archiveState?.id===conversationId&&!archiveState.archived&&needsStageReview(stages.find(s=>s.id===stageId)?.name,reviewedAt,now);
 async function changeStage(next:string){
  if(!next||saving||!canEdit)return;
  setSaving(true);
  try {
   const {error}=await supabase.rpc("set_conversation_stage",{p_conversation_id:conversationId,p_stage_id:next});
   if(error)throw error;
   setStageId(next);setReviewedAt(new Date().toISOString());setNow(Date.now());
   window.dispatchEvent(new Event("wacrm:sales-stage-changed"));
   toast.success(due?"Estado revisado.":t("saved"));
  }catch{toast.error(t("saveFailed"));}
  finally{setSaving(false);}
 }
 return <div className="crm-stage-row shrink-0 border-b border-border bg-card px-2 py-0.5">
  <div className="flex min-w-0 items-center gap-1.5">
   <label htmlFor={`sales-stage-${conversationId}`} className="flex shrink-0 items-center gap-1 text-xs font-medium text-foreground"><GitBranch className="size-3.5 text-primary"/><span>Etapa</span></label>
   {(loading||saving)&&<Loader2 className="size-4 animate-spin" aria-label={t("saving")}/>}
   <select id={`sales-stage-${conversationId}`} value={stageId} disabled={!canEdit||loading||saving||failed||!stages.length} onChange={e=>void changeStage(e.target.value)} className="crm-compact-action h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
    {!stageId&&<option value="" disabled>{loading?t("loading"):t("chooseStage")}</option>}
    {stages.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
   </select>
   {due&&<button type="button" disabled={loading||saving||failed||!stageId} onClick={()=>void changeStage(stageId)} className="crm-compact-action inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground disabled:opacity-50" aria-label="Confirmar estado actual: 72 horas sin actualizar" title="72 h sin actualizar · Confirmar estado actual o elegir otra etapa"><span aria-hidden="true" className="crm-review-heartbeat size-2 rounded-full bg-amber-400"/>Confirmar</button>}
  </div>
  {reviewEnabled&&<CommercialObjections key={conversationId} conversationId={conversationId} compact/>}
  {failed&&<p role="alert" className="text-center text-xs">{t("loadFailed")} <button type="button" className="underline text-primary" onClick={()=>{setFailed(false);setLoading(true);setRetry(n=>n+1);}}>Reintentar</button></p>}
 </div>;
}
