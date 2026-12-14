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
  let cancelled=false;let request=0;
  const sync=async()=>{
   const ticket=++request;
   try {
    const {catalog,dealResult,archiveResult}=await load();
    if(cancelled||ticket!==request)return;
    setArchiveState(archiveResult.error?null:{id:conversationId,archived:!!archiveResult.data?.length});
    if(dealResult.error){setFailed(true);return;}
    const deal=dealResult.data?.[0];
    setStages(catalog.filter(s=>s.pipeline_id===deal?.pipeline_id));
    setStageId(deal?.stage_id??"");setReviewedAt(deal?.stage_reviewed_at??null);setFailed(false);setNow(Date.now());
   }catch{if(!cancelled&&ticket===request)setFailed(true);}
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
  return()=>{cancelled=true;clearInterval(timer);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("wacrm:sales-stage-changed",refresh);window.removeEventListener("wacrm:conversation-archive-changed",refresh);if(channel)void supabase.removeChannel(channel);};
 },[load,supabase,conversationId,instanceId,reviewEnabled]);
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
 return <div className="crm-stage-row shrink-0 border-b border-border bg-card px-1.5 py-0.5 sm:px-3 sm:py-2">
  {due&&<div className="mb-1 hidden items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 sm:flex" role="status"><span aria-hidden="true" className="crm-review-heartbeat mt-1 size-2.5 shrink-0 rounded-full bg-amber-500"/><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-foreground">¿En qué estado está el cliente?</p><p className="text-[10px] text-muted-foreground">72 h sin actualizar · Solo interno. Elegí una etapa o confirmá la actual.</p></div></div>}
  <div className="grid min-w-0 grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 sm:flex sm:gap-2">
   <label htmlFor={`sales-stage-${conversationId}`} className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-foreground sm:text-sm"><GitBranch className="size-3.5 text-primary"/><span>Etapa</span></label>
   {(loading||saving)&&<Loader2 className="size-4 animate-spin" aria-label={t("saving")}/>}
   <select id={`sales-stage-${conversationId}`} value={stageId} disabled={!canEdit||loading||saving||failed||!stages.length} onChange={e=>void changeStage(e.target.value)} className="crm-compact-action col-span-2 row-start-2 h-8 w-full min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:h-9 sm:w-auto sm:text-sm">
    {!stageId&&<option value="" disabled>{loading?t("loading"):t("chooseStage")}</option>}
    {stages.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
   </select>
   {due&&<button type="button" disabled={loading||saving||failed||!stageId} onClick={()=>void changeStage(stageId)} className="crm-compact-action col-start-2 row-start-1 inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-50" title="Confirmar estado actual"><span aria-hidden="true" className="crm-review-heartbeat size-2 rounded-full bg-amber-400"/>Confirmar</button>}
  </div>
  {reviewEnabled&&<CommercialObjections key={conversationId} conversationId={conversationId}/>}
  {failed&&<p role="alert" className="text-center text-xs">{t("loadFailed")}</p>}
 </div>;
}
