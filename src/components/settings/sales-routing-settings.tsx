"use client";

import { useEffect, useState } from "react";
import { Check, ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { safeReferralUrl } from "@/lib/whatsapp/ad-referral";

type Advisor = {id:string;name:string;enabled:boolean};
type Rule = {id:string;label:string;source_type:string|null;source_id:string|null;source_url:string|null;enabled_assignees:string[]};
type Detected = {ref_key:string;source_type:string;source_id:string|null;source_url:string|null;label:string;message_count:number};
type Data = {advisors:Advisor[];rules:Rule[];detected:Detected[]};
const endpoint="/api/account/sales-routing";

function AdvisorSwitch({name,enabled,busy,disabled,onToggle}:{name:string;enabled:boolean;busy?:boolean;disabled?:boolean;onToggle:()=>void}){
  return <div className="flex items-center justify-between gap-2 px-3 py-2">
    <span className="min-w-0 break-words text-sm font-medium">{name}</span>
    <div className="flex shrink-0 items-center gap-2">
      <span className="text-xs text-muted-foreground" aria-live="polite">{busy?"Guardando…":enabled?"Activo":"Pausado"}</span>
      <button type="button" role="switch" aria-checked={enabled} aria-label={"Recibir clientes: "+name} disabled={disabled} onClick={onToggle}
        className="inline-flex h-11 w-14 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">
        <span aria-hidden="true" className={"relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors "+(enabled?"bg-emerald-600":"bg-slate-400 dark:bg-slate-600")}>
          <span className={"absolute left-1 size-5 rounded-full bg-white shadow-sm transition-transform "+(enabled?"translate-x-5":"translate-x-0")}/>
        </span>
      </button>
    </div>
  </div>;
}

/** Full-width selection control, with both color and text indicating state.
 * The existing general routing switch is intentionally left unchanged. */
function PublicationAdvisorButton({name,enabled,busy,disabled,onToggle}:{name:string;enabled:boolean;busy?:boolean;disabled?:boolean;onToggle:()=>void}){
  return (
    <button type="button" role="switch" aria-checked={enabled} aria-busy={!!busy}
      aria-label={"Recibir mensajes de esta publicación: "+name} disabled={disabled} onClick={onToggle}
      className={"flex min-h-16 w-full items-center gap-3 rounded-xl border-2 px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-65 "+(enabled
        ?"border-emerald-500 bg-emerald-50 text-emerald-950 hover:bg-emerald-100 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-100 dark:hover:bg-emerald-950/60"
        :"border-border bg-muted/35 text-foreground hover:border-muted-foreground/60 hover:bg-muted")}>
      <span aria-hidden="true" className={"flex size-8 shrink-0 items-center justify-center rounded-full border-2 "+(enabled?"border-emerald-600 bg-emerald-600 text-white":"border-muted-foreground/40 bg-card text-muted-foreground")}>
        {busy?<LoaderCircle className="size-4 animate-spin"/>:enabled?<Check className="size-5"/>:<span className="h-0.5 w-3 rounded-full bg-current"/>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-semibold leading-tight">{name}</span>
        <span className={"mt-1 block text-xs font-medium "+(enabled?"text-emerald-700 dark:text-emerald-300":"text-muted-foreground")} aria-live="polite">{busy?"Guardando…":enabled?"Recibe clientes":"No recibe clientes"}</span>
      </span>
      <span aria-hidden="true" className={"relative h-6 w-11 shrink-0 rounded-full transition-colors "+(enabled?"bg-emerald-600":"bg-slate-400 dark:bg-slate-600")}>
        <span className={"absolute left-1 top-1 size-4 rounded-full bg-white shadow-sm transition-transform "+(enabled?"translate-x-5":"translate-x-0")}/>
      </span>
    </button>
  );
}

export function SalesRoutingSettings(){
  const [tab,setTab]=useState<"general"|"publication">("general");
  const [data,setData]=useState<Data|null>(null);
  const [busy,setBusy]=useState<string|null>(null);
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  const [creating,setCreating]=useState(false);
  const [label,setLabel]=useState("");
  const [url,setUrl]=useState("");
  const [detectionKey,setDetectionKey]=useState("");
  const [draftAssignees,setDraftAssignees]=useState<string[]>([]);

  useEffect(()=>{
    let active=true;
    fetch(endpoint,{cache:"no-store"}).then(async res=>{
      if(!res.ok)throw new Error("No se pudo cargar la distribución.");
      const body=await res.json();
      if(!Array.isArray(body.advisors)||!Array.isArray(body.rules)||!Array.isArray(body.detected))throw new Error("Respuesta inválida");
      if(active){setData(body);setFailed(false);}
    }).catch(()=>{if(active)setFailed(true);});
    return()=>{active=false;};
  },[retry]);

  async function mutate(key:string,body:Record<string,unknown>,onSuccess:(value:Record<string,unknown>)=>void){
    if(busy)return;
    setBusy(key);
    try{
      const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await res.json();
      if(!res.ok)throw new Error(result.error||"No se pudo guardar.");
      onSuccess(result);
      toast.success("Distribución actualizada.");
    }catch(error){
      toast.error(error instanceof Error?error.message:"No se pudo guardar.");
      setRetry(n=>n+1);
    }finally{setBusy(null);}
  }

  function resetDraft(){
    setCreating(false);setLabel("");setUrl("");setDetectionKey("");setDraftAssignees([]);
  }

  const advisors=data?.advisors??[];
  const rules=data?.rules??[];
  const detected=(data?.detected??[]).filter(d=>!rules.some(r=>d.source_id!==null&&r.source_id===d.source_id&&r.source_type===d.source_type || !d.source_id&&!r.source_id&&r.source_url===d.source_url));
  const enabledCount=advisors.filter(a=>a.enabled).length;
  const canSave=!!(detectionKey||safeReferralUrl(url))&&draftAssignees.length>0;
  const toggleGeneral=(a:Advisor)=>void mutate("g:"+a.id,{action:"general",userId:a.id,enabled:!a.enabled},value=>{
    if(!Array.isArray(value.paused))throw new Error("Respuesta inválida.");
    const paused=value.paused;
    setData(current=>current?{...current,advisors:current.advisors.map(item=>({...item,enabled:!paused.includes(item.id)}))}:null);
  });
  const toggleRule=(r:Rule,a:Advisor)=>void mutate(r.id+":"+a.id,{action:"publication-toggle",ruleId:r.id,userId:a.id,enabled:!r.enabled_assignees.includes(a.id)},value=>{
    if(!Array.isArray(value.enabledAssignees))throw new Error("Respuesta inválida.");
    const next=value.enabledAssignees as string[];
    setData(current=>current?{...current,rules:current.rules.map(item=>item.id===r.id?{...item,enabled_assignees:next}:item)}:null);
  });
  const createRule=()=>void mutate("create",{action:"publication-create",label,url,detectionKey,assignees:draftAssignees},()=>{
    resetDraft();setRetry(n=>n+1);
  });

  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-2">
      <div role="group" aria-label="Tipo de distribución" className="grid w-full min-w-0 grid-cols-1 gap-2 min-[500px]:grid-cols-2 sm:w-auto">
        {([{id:"general",label:"Distribución general"},{id:"publication",label:"Distribución por publicación"}] as const).map(item=>
          <button key={item.id} type="button" aria-pressed={tab===item.id} onClick={()=>setTab(item.id)} className={"min-h-[44px] w-full rounded-lg border-2 px-3 py-2 text-center text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary "+(tab===item.id?"border-primary bg-primary text-primary-foreground":"border-primary/70 bg-primary/5 text-primary hover:bg-primary/10")}>{item.label}</button>)}
      </div>
      <button type="button" aria-label="Actualizar distribución" disabled={!!busy} onClick={()=>{setFailed(false);setRetry(n=>n+1);}} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs hover:bg-muted disabled:opacity-50"><RefreshCw className="size-3.5"/>Actualizar</button>
    </div>
    {failed?<div role="alert" className="rounded-lg border p-4 text-sm">No se pudo cargar la distribución. <button type="button" className="font-semibold underline" onClick={()=>{setFailed(false);setRetry(n=>n+1);}}>Reintentar</button></div>
    :!data?<p className="text-sm text-muted-foreground">Cargando distribución…</p>
    :tab==="general"?<section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div><h2 className="font-semibold">Distribución general</h2><p className="mt-1 text-xs text-muted-foreground">Elegí quién recibe nuevos clientes sin una regla de publicación. Los habilitados reciben un cliente por turno.</p></div>
      <p className="text-xs text-muted-foreground">{enabledCount} de {advisors.length} asesores habilitados</p>
      <div className="divide-y divide-border rounded-lg border border-border">
        {advisors.map(a=><AdvisorSwitch key={a.id} name={a.name} enabled={a.enabled} busy={busy==="g:"+a.id} disabled={!!busy} onToggle={()=>toggleGeneral(a)}/>)}
        {!advisors.length&&<p className="p-3 text-sm text-muted-foreground">No hay asesores registrados.</p>}
      </div>
      {enabledCount===0&&<p role="status" className="rounded-lg border border-amber-500/40 p-3 text-sm">Sin asesores habilitados: los clientes quedarán pendientes y sin asignar.</p>}
      <p className="text-xs text-muted-foreground">Esta configuración es compartida. No modifica los clientes ya asignados ni las bandejas privadas.</p>
    </section>:<section className="space-y-3">
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Distribución por publicación</h2><p className="mt-1 text-xs text-muted-foreground">Solo reciben los asesores activos de cada regla, independientemente de la distribución general.</p></div>
        <button type="button" disabled={!!busy} onClick={()=>setCreating(true)} className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">+ Agregar publicación</button></div>
        {detected.length>0&&<p className="mt-3 text-xs text-muted-foreground">{detected.length} publicaciones detectadas sin regla específica.</p>}
      </div>
      {creating&&<div className="space-y-3 rounded-xl border border-primary/40 bg-card p-4">
        <h3 className="font-semibold">Configurar publicación</h3>
        <label className="block text-xs font-medium">Publicación detectada por Meta
          <select className="mt-1 block w-full rounded-lg border bg-background p-2 text-sm" value={detectionKey} disabled={!!busy} onChange={e=>{const key=e.target.value;setDetectionKey(key);const found=detected.find(d=>d.ref_key===key);if(found)setLabel(found.label);}}>
            <option value="">Ingresar enlace manualmente</option>
            {detected.map(d=><option key={d.ref_key} value={d.ref_key}>{d.label}{d.source_id?" · "+d.source_id:""}</option>)}
          </select>
        </label>
        {!detectionKey&&<label className="block text-xs font-medium">Enlace de la publicación
          <input value={url} disabled={!!busy} onChange={e=>setUrl(e.target.value)} type="url" placeholder="https://www.facebook.com/..." className="mt-1 block w-full rounded-lg border bg-background p-2 text-sm"/>
          <span className="mt-1 block font-normal text-muted-foreground">Solo se aplicará si Meta entrega el mismo enlace. Para garantizar la coincidencia, elegí una publicación detectada cuando esté disponible.</span>
        </label>}
        <label className="block text-xs font-medium">Nombre de referencia
          <input value={label} disabled={!!busy} onChange={e=>setLabel(e.target.value)} maxLength={250} placeholder="Ej. Gol Trend 2015" className="mt-1 block w-full rounded-lg border bg-background p-2 text-sm"/>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">Asesores que recibirán esta publicidad</p>
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold tabular-nums" aria-live="polite">{draftAssignees.length} de {advisors.length} activos</span>
        </div>
        <div className="grid grid-cols-1 gap-2 min-[500px]:grid-cols-2" role="group" aria-label="Seleccionar asesores para esta publicación">{advisors.map(a=><PublicationAdvisorButton key={a.id} name={a.name} enabled={draftAssignees.includes(a.id)} disabled={!!busy} onToggle={()=>setDraftAssignees(old=>old.includes(a.id)?old.filter(id=>id!==a.id):[...old,a.id])}/>)}</div>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={!!busy||!canSave} onClick={createRule} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy==="create"?"Guardando…":"Guardar publicación"}</button><button type="button" disabled={!!busy} onClick={resetDraft} className="rounded-lg border px-3 py-2 text-sm">Cancelar</button></div>
      </div>}
      {rules.length===0&&!creating&&<div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">Todavía no hay publicaciones configuradas. Agregá una por enlace o elegí una detectada por Meta.</div>}
      {rules.map(r=>{
        const safe=safeReferralUrl(r.source_url);
        const active=advisors.filter(a=>r.enabled_assignees.includes(a.id)).length;
        return <article key={r.id} className="space-y-3 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1"><h3 className="break-words text-sm font-semibold">{r.label}</h3><p className="mt-0.5 break-all text-xs text-muted-foreground">{r.source_id?"ID de Meta: "+r.source_id:"Regla por enlace exacto"}</p></div>
            {safe&&<a href={safe} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">Ver publicación <ExternalLink className="size-3"/></a>}
          </div>
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-muted-foreground">Asesores de esta publicación</span><span className={"rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums "+(active?"bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300":"bg-muted text-muted-foreground")} aria-live="polite">{active} de {advisors.length} activos</span></div>
          <div className="grid grid-cols-1 gap-2 min-[500px]:grid-cols-2" role="group" aria-label={"Asesores de "+r.label}>{advisors.map(a=><PublicationAdvisorButton key={a.id} name={a.name} enabled={r.enabled_assignees.includes(a.id)} busy={busy===r.id+":"+a.id} disabled={!!busy} onToggle={()=>toggleRule(r,a)}/>)}</div>
          {active===0&&<p role="status" className="rounded-lg border border-amber-500/40 p-2 text-xs">Sin asesores activos: los clientes de esta publicación quedarán sin asignar.</p>}
          <div className="flex items-center justify-end"><button type="button" disabled={!!busy} onClick={()=>{if(window.confirm("¿Quitar esta regla? Los futuros clientes de esta publicación volverán a la distribución general."))void mutate("remove:"+r.id,{action:"publication-remove",ruleId:r.id},()=>setData(old=>old?{...old,rules:old.rules.filter(x=>x.id!==r.id)}:null));}} className="rounded-md px-2 py-1 text-xs text-destructive hover:bg-muted disabled:opacity-50">Quitar regla</button></div>
        </article>;
      })}
    </section>}
  </section>;
}
