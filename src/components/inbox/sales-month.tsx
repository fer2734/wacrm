"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useSharedResource} from "@/hooks/use-shared-resource";
import {History,PhoneCall,Copy,Check} from "lucide-react";
import {toast} from "sonner";
import {useAuth} from "@/hooks/use-auth";
import {createClient} from "@/lib/supabase/client";
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from "@/components/ui/dialog";
export const names=["Nuevo","Sin Respuesta Inicial","Derivar - Sin respuesta","Contactado","Llamar más tarde","Propuesta enviada","Propuesta enviada - Sin respuesta","Interesado","Entrevista pactada","Próximo a cierre","Venta cerrada","Seguimiento futuro","No interesado"];
export const refKey=(cid?:string|null,line?:string,chat?:string)=>cid?"c:"+cid:"p:"+line+":"+chat;
export const query=(k:string,f="")=>typeof window==="undefined"?f:new URLSearchParams(location.search).get(k)??f;
export function months(now=new Date()){
 const d=new Date(now.getTime()-10800000);
 return Array.from({length:13},(_,i)=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+i,1)).toISOString().slice(0,7));
}
export function monthName(m:string){return m?["ENE","FEB","MAR","ABR","MAY","JUN","JUL","AGO","SEP","OCT","NOV","DIC"][Number(m.slice(5))-1]+" "+m.slice(0,4):"Sin definir"}
export function matchesMonth(filter:string,m?:string){return !filter||filter==="all"||(filter==="none"?!m:filter===m)}
type MapM=Record<string,string>;
const emptyMonths:MapM={};
export function useMonths(){
 const {accountId,user,accountRole}=useAuth();
 const identity=accountId&&user?.id&&accountRole?JSON.stringify(["sales-months",accountId,user.id,accountRole]):"";
 const load=useCallback(async(signal:AbortSignal)=>{
  if(!accountId)return emptyMonths;
  const {data,error}=await createClient().rpc("valle_months",{p_account:accountId}).abortSignal(signal);
  if(error)throw error;return (data||{}) as MapM;
 },[accountId]);
 // The list and every opened chat now subscribe to the same account-scoped
 // month snapshot rather than fetching the entire month catalog per chat.
 const result=useSharedResource({key:identity,load,events:["focus","valle-month"],tables:["valle_sales_events","conversations","private_wa_inboxes"],interval:90000});
 return result.data??emptyMonths;
}
export function MonthFilter({value,change,values}:{value:string;change:(s:string)=>void;values:MapM}){
 return <select className="h-7 min-w-0 rounded border bg-background px-1 text-[11px]" aria-label="Filtrar por mes de ingreso" title="Mes de ingreso" value={value} onChange={e=>change(e.target.value)}><option value="all">Todo mes</option><option value="none">Sin mes</option>{Array.from(new Set([...months(),...Object.values(values).filter(Boolean)])).sort().map(m=><option key={m} value={m}>{monthName(m)}</option>)}</select>
}
export function MonthTag({m,s}:{m?:string;s?:string}){
 if(!m)return null;
 const [now,next]=months();
 return <span className="wa-stage rounded px-1.5 py-0.5 text-[11px] font-semibold" data-tone={m<now?s==="Venta cerrada"?"gray":"red":m===now?"green":m===next?"orange":"blue"}>{monthName(m)}</span>
}
export function RegisterCallButton({k,disabled=false,withLabel=false,mobileLabel=false,className=""}:{k:string;disabled?:boolean;withLabel?:boolean;mobileLabel?:boolean;className?:string}){
 const {accountId}=useAuth();
 const [busy,setBusy]=useState(false);
 const busyRef=useRef(false);
 const [confirmation,setConfirmation]=useState<{accountId:string;key:string}|null>(null);
 const open=!!confirmation&&confirmation.key===k&&confirmation.accountId===accountId&&!disabled;
 async function register(){
  if(!accountId||!open||disabled||busyRef.current)return;
  busyRef.current=true;setBusy(true);
  try{
   const {error}=await createClient().rpc("valle_sales_event",{p_account:accountId,p_key:k,p_action:"attempt",p_month:null});
   if(error)throw error;
   setConfirmation(null);
   window.dispatchEvent(new Event("wacrm:sales-stage-changed"));
   window.dispatchEvent(new Event("wacrm:call-attempt-registered"));
   if(k.startsWith("p:"))window.dispatchEvent(new CustomEvent("wacrm:cache-change",{detail:{table:"private_wa_chats",linkedNumber:k.split(":")[1]}}));
   toast.success("Intento de hoy registrado");
  }catch{toast.error("No se pudo registrar la llamada")}finally{busyRef.current=false;setBusy(false)}
 }
 return <>
  <button type="button" disabled={disabled||busy||!accountId} title="Registrar intento de contacto de hoy" aria-label="Registrar llamada" className={"inline-flex min-h-[44px] min-w-[44px] shrink-0 touch-manipulation items-center justify-center rounded p-1 text-primary hover:bg-muted disabled:opacity-50 lg:min-h-0 lg:min-w-0 "+(withLabel?(mobileLabel?"h-7 gap-1 whitespace-nowrap border border-primary/30 px-1.5 text-[11px] font-medium ":"lg:h-7 lg:whitespace-nowrap lg:border lg:border-primary/30 lg:px-2 lg:text-[11px] lg:font-medium "):"")+className} onClick={event=>{event.stopPropagation();if(accountId&&!disabled&&!busyRef.current)setConfirmation({accountId,key:k});}}><PhoneCall size={15} className={withLabel&&!mobileLabel?"lg:hidden":"shrink-0"}/>{withLabel&&<span className={mobileLabel?"":"hidden lg:inline"}>{busy?"Guardando…":"Registrar Llamada"}</span>}</button>
  <Dialog open={open} onOpenChange={value=>{if(!value&&!busyRef.current)setConfirmation(null);}}>
   <DialogContent showCloseButton={!busy}>
    <DialogHeader><DialogTitle>Registrar llamada</DialogTitle><DialogDescription>¿Registrar un intento de contacto realizado hoy? Se cuenta un intento por día.</DialogDescription></DialogHeader>
    <DialogFooter>
     <button type="button" disabled={busy} onClick={()=>setConfirmation(null)} className="min-h-[44px] touch-manipulation rounded-md border border-border px-4 py-2 font-medium disabled:opacity-50">Cancelar</button>
     <button type="button" disabled={busy||!open} onClick={()=>void register()} className="min-h-[44px] touch-manipulation rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50">{busy?"Registrando…":"Confirmar"}</button>
    </DialogFooter>
   </DialogContent>
  </Dialog>
 </>
}
export function MonthEdit({k,m,disabled=false,showCall=true}:{k:string;m?:string;disabled?:boolean;showCall?:boolean}){
 const {accountId}=useAuth();const [busy,setBusy]=useState(false);const [history,setHistory]=useState<{month:string;by:string;when:string}[]|null>(null);
 async function act(action:"month"|"history",value?:string){
 if(!accountId||busy)return;
 setBusy(true);
 try{
 const {data,error}=await createClient().rpc("valle_sales_event",{p_account:accountId,p_key:k,p_action:action,p_month:value||null});
 if(error)throw error;
 if(action==="history")setHistory(data);
 else{window.dispatchEvent(new CustomEvent("valle-month",{detail:{key:k,m:value||""}}));toast.success("Mes de ingreso guardado");}
 }catch{toast.error("No se pudo completar la acción")}finally{setBusy(false)}
 }
 const opts=months();
 return <span className="inline-flex max-w-full items-center gap-1 text-xs">
 <select disabled={disabled||busy} title="Mes de ingreso previsto" aria-label="Mes de ingreso previsto" className="h-7 min-w-0 rounded border bg-background px-1 text-[11px]" value={m||""} onChange={e=>void act("month",e.target.value)}><option value="">Mes de ingreso</option>{m&&!opts.includes(m)&&<option value={m} disabled>{monthName(m)}</option>}{opts.map(x=><option key={x} value={x}>{monthName(x)}</option>)}</select>
 <button type="button" disabled={disabled||busy} title="Historial del mes de ingreso" aria-label="Historial del mes de ingreso" className="shrink-0 p-1" onClick={()=>void act("history")}><History size={15}/></button>
 {showCall&&<RegisterCallButton key={k} k={k} disabled={disabled||busy}/>}
 <Dialog open={!!history} onOpenChange={v=>{if(!v)setHistory(null)}}><DialogContent><DialogHeader><DialogTitle>Historial del mes de ingreso</DialogTitle></DialogHeader><div className="max-h-[60vh] overflow-auto text-sm">{history?.length?history.map((h,n)=><div className="py-2 border-b" key={n}><b>{monthName(h.month)}</b> · {h.by} · {new Date(h.when).toLocaleString("es-AR")}</div>):"Sin cambios registrados"}</div></DialogContent></Dialog></span>
}
export function CopyPhone({phone}:{phone:string}){
 const [ok,setOk]=useState(false);
 useEffect(()=>{if(ok){const t=setTimeout(()=>setOk(false),1500);return()=>clearTimeout(t)}},[ok]);
 return <button type="button" className="ml-3 inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-primary/10 px-1.5 text-[11px] font-semibold text-primary hover:bg-primary/20" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();void navigator.clipboard.writeText(phone).then(()=>setOk(true)).catch(()=>toast.error("No se pudo copiar"))}}>{ok?<Check size={15}/>:<Copy size={15}/>}{ok?"Copiado":"Copiar"}</button>
}
export function stageError(e:unknown){const msg=(e as {message?:string})?.message||"";return /^(Agendá|Elegí|Se requieren|Nota obligatoria)/.test(msg)?msg:"No se pudo guardar la etapa"}
