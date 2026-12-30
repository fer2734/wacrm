"use client";

import { useCallback, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useSharedResource } from "@/hooks/use-shared-resource";
import { ClipboardList, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

import {botSummaryGroups,type SummaryFields} from "@/lib/inbox/bot-summary";

export function BotIntakeSummary({ conversationId, contactId, showHeading = true }: { conversationId: string; contactId?: string; showHeading?: boolean }) {
  const {accountId,user,accountRole}=useAuth();
  const [retryKey,setRetryKey]=useState(0);
  const load=useCallback(async(signal:AbortSignal)=>{
    const db=createClient();
    const summary=db.rpc("get_conversation_intake_summary",{p_conversation_id:conversationId}).abortSignal(signal);
    const info=contactId?Promise.resolve(db.from("contacts").select("sales_info").eq("id",contactId).abortSignal(signal).maybeSingle()).catch(()=>null):Promise.resolve(null);
    const [result,commercial]=await Promise.all([summary,info]);
    if(result.error){
      const error=Object.assign(new Error(result.status===401?"Tu sesión necesita actualizarse. Volvé a iniciar sesión.":result.status===403||result.error.code==="42501"?"No tenés acceso al resumen de esta conversación.":"No se pudo consultar el resumen del bot."),{status:result.status,code:result.error.code});
      throw error;
    }
    const data=result.data;
    return {vars:data&&typeof data==="object"&&!Array.isArray(data)?data as SummaryFields:{},salesInfo:commercial&&!commercial.error?commercial.data?.sales_info??null:null};
  },[conversationId,contactId]);
  const resource=useSharedResource({
    key:accountId&&user?.id&&accountRole?JSON.stringify(["bot-summary",accountId,user.id,accountRole,conversationId,contactId,retryKey]):"",
    load,events:["wacrm:sales-info-changed"],tables:["flow_runs","contacts","conversation_access"],interval:30000,retain:true,refreshAfterMs:30000
  });
  const vars=resource.data?.vars??null,salesInfo=resource.data?.salesInfo??null;
  const loading=resource.loading;
  const error=resource.error?resource.error instanceof Error?resource.error.message:"No se pudo consultar el resumen del bot.":null;

  const groups = botSummaryGroups(vars);

  return (
    <section aria-label="Resumen Bot" className="min-w-0 shrink-0 bg-card px-2 py-1.5">
      {showHeading&&<h3 className="mb-1 flex items-center gap-1 text-xs font-semibold text-foreground">
        <ClipboardList className="size-3.5 shrink-0 text-primary" /> Resumen Bot
      </h3>}
      {salesInfo!==null && <div className="mb-1.5 rounded-md border border-border bg-muted/40 px-1.5 py-1"><p className="text-[10px] font-semibold text-muted-foreground">Información comercial actualizada</p><p className="whitespace-pre-wrap break-words text-[11px] leading-tight [overflow-wrap:anywhere]">{salesInfo||"Sin información"}</p></div>}
      {loading ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando resumen...</p>
        : error && !resource.data ? <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="text-xs text-destructive">{error}</p><button type="button" className="text-xs font-semibold text-primary underline underline-offset-2" onClick={()=>setRetryKey(value=>value+1)}>Reintentar</button></div>
        : groups.length === 0 ? <p className="text-xs text-muted-foreground">No hay respuestas del flujo registradas.</p>
        : <div className="space-y-1 rounded-md border border-border bg-muted/25 px-1.5 py-1.5">
            {groups.map(group=><div key={group.title} className="min-w-0 border-b border-border/70 pb-1 last:border-0 last:pb-0">
              <h4 className="mb-0.5 text-[10px] font-semibold text-primary">{group.title}</h4>
              <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                {group.rows.map(row=><div key={row.key} className={`min-w-0 text-[11px] leading-[1.3] [overflow-wrap:anywhere] ${row.wide||row.value.length>28?"col-span-2":""}`}>
                  <dt className="inline font-medium text-muted-foreground">{row.label}: </dt>
                  <dd className="inline whitespace-pre-wrap font-semibold text-foreground">{row.value}</dd>
                </div>)}
              </dl>
            </div>)}
          </div>}
    </section>
  );
}
