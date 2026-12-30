"use client";

import {useCallback, useState} from "react";
import {ChevronDown, History} from "lucide-react";
import {useAuth} from "@/hooks/use-auth";
import {useSharedResource} from "@/hooks/use-shared-resource";
import {createClient} from "@/lib/supabase/client";
import {ASSIGNMENT_PAGE_SIZE, manualAssigneeLabel} from "@/lib/inbox/assignment-history";
import type {Profile} from "@/types";

type AssignmentRow = {id:string; previous_stage:string|null; new_stage:string; changed_at:string; actor_name:string|null};
type Props = {contactId:string; assignedAgentId?:string|null; assignedAt?:string|null; assignedLabel?:string; mobile?:boolean};
const dateFormat = new Intl.DateTimeFormat("es-AR",{timeZone:"America/Argentina/Salta",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});

export function AssignmentHistory({contactId,assignedAgentId,assignedAt,assignedLabel,mobile=false}:Props){
  const {accountId,user,accountRole}=useAuth();
  const [offset,setOffset]=useState(0);
  const [expanded,setExpanded]=useState(false);
  const load=useCallback(async(signal:AbortSignal)=>{
    const db=createClient();
    const [history,assignees] = await Promise.all([
      db.from("contact_stage_history").select("id,previous_stage,new_stage,changed_at,actor_name")
        .eq("account_id",accountId!).eq("contact_id",contactId).eq("event_type","assignment")
        .order("changed_at",{ascending:false}).order("id",{ascending:false})
        .range(offset,offset+ASSIGNMENT_PAGE_SIZE).abortSignal(signal),
      db.from("profiles").select("user_id,full_name,account_role").eq("account_id",accountId!).abortSignal(signal),
    ]);
    if(history.error) throw history.error;
    const profile=(assignees.data as Pick<Profile,"user_id"|"full_name"|"account_role">[]|null)?.find(p=>p.user_id===assignedAgentId);
    return {rows:(history.data??[]) as AssignmentRow[],current:assignedAgentId?manualAssigneeLabel(profile):"Sin asignar"};
  },[accountId,contactId,assignedAgentId,offset]);
  const r=useSharedResource({
    key:accountId&&user?.id&&accountRole&&(!mobile||expanded)?JSON.stringify(["assignment-history",accountId,user.id,accountRole,contactId,assignedAgentId??null,assignedAt??null,offset]):"",
    load,events:["wacrm:assignment-changed"],tables:["contact_stage_history","profiles"],interval:120000,retain:true
  });
  const rows=r.data?.rows.slice(0,ASSIGNMENT_PAGE_SIZE)??[];
  const current=r.data?.current??(assignedAgentId?assignedLabel||"Asesor asignado":"Sin asignar");
  const content=<>
    {assignedAt&&assignedAgentId&&<p className="mb-1 text-[11px] tabular-nums text-muted-foreground">Desde {dateFormat.format(new Date(assignedAt))}</p>}
    {!r.data?<p className="text-xs text-muted-foreground">{r.loading?"Cargando historial…":"No se pudo cargar el historial."}</p>:
      rows.length===0?<p className="text-xs text-muted-foreground">Sin asignaciones anteriores registradas.</p>:
        <div className="max-h-40 space-y-1 overflow-y-auto overscroll-contain pr-1" aria-label="Cambios de asesor">
          {rows.map(row=><article key={row.id} className="min-w-0 rounded-md border border-border bg-background px-2 py-1.5">
            <p className="break-words text-xs leading-snug"><span className="text-muted-foreground">{row.previous_stage||"Sin asignar"} → </span><strong>{row.new_stage}</strong></p>
            <p className="mt-0.5 break-words text-[11px] text-muted-foreground"><time dateTime={row.changed_at}>{dateFormat.format(new Date(row.changed_at))}</time>{row.actor_name&&" · Por "+row.actor_name}</p>
          </article>)}
        </div>}
    {(offset>0||(r.data?.rows.length??0)>ASSIGNMENT_PAGE_SIZE)&&<nav aria-label="Páginas del historial de asesores" className="mt-1 flex items-center justify-between gap-1 text-xs">
      <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-40" disabled={offset===0} onClick={()=>setOffset(x=>Math.max(0,x-ASSIGNMENT_PAGE_SIZE))}>Más recientes</button>
      <button type="button" className="rounded border border-border px-2 py-1 disabled:opacity-40" disabled={!r.data||r.data.rows.length<=ASSIGNMENT_PAGE_SIZE} onClick={()=>setOffset(x=>x+ASSIGNMENT_PAGE_SIZE)}>Anteriores</button>
    </nav>}
  </>;
  if(mobile)return <section className="shrink-0 border-b border-border bg-card px-2 py-1 lg:hidden" aria-label="Historial de asesores">
    <button type="button" className="flex min-h-9 w-full min-w-0 items-center gap-1.5 rounded-md border border-border bg-background px-2 text-left text-xs" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>
      <History className="size-4 shrink-0 text-primary" aria-hidden="true"/><span className="shrink-0 font-semibold">Historial de asesores</span><span className="ml-auto min-w-0 truncate text-muted-foreground" title={current}>{current}</span><ChevronDown className={"size-4 shrink-0 transition-transform "+(expanded?"rotate-180":"")} aria-hidden="true"/>
    </button>
    {expanded&&<div className="pt-1.5"><p className="mb-1 break-words text-xs"><span className="text-muted-foreground">Actual: </span><strong>{current}</strong></p>{content}</div>}
  </section>;
  return <section className="mb-2 min-w-0 shrink-0 rounded-lg border border-primary/30 bg-primary/[0.04] p-2" aria-label="Historial de asesores">
    <h4 className="mb-1 flex items-center gap-1.5 text-sm font-semibold"><History className="size-4 shrink-0 text-primary" aria-hidden="true"/> Historial de asesores</h4>
    <p className="mb-1 break-words text-xs"><span className="text-muted-foreground">Actual: </span><strong>{current}</strong></p>
    {content}
  </section>;
}
