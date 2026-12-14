"use client";
import {useCallback,useEffect,useState} from "react";
import {ChevronDown} from "lucide-react";
import {toast} from "sonner";
import {useAuth} from "@/hooks/use-auth";
import {createClient} from "@/lib/supabase/client";
export type ObjectionOption={id:string;label:string;active:boolean};
export type ObjectionEntry={id:string;objection_id:string;label?:string;created_at:string;resolved_at:string|null};
const EVENT="wacrm:objections-changed";
let cached:{account:string;promise:Promise<ObjectionOption[]>;expires:number}|null=null;
export function invalidateObjections(){cached=null;window.dispatchEvent(new Event(EVENT))}
function catalog(account:string){
 if(cached?.account===account&&cached.expires>Date.now())return cached.promise;
 const promise=Promise.resolve(createClient().from("commercial_objections").select("id,label,active").eq("account_id",account).order("label")).then(({data,error})=>{if(error)throw error;return (data??[]) as ObjectionOption[]}).catch(e=>{cached=null;throw e});
 cached={account,promise,expires:Date.now()+60000};return promise;
}
export function useObjectionCatalog(){
 const {accountId}=useAuth();const [items,setItems]=useState<ObjectionOption[]>([]);const [failed,setFailed]=useState(false);
 useEffect(()=>{let live=true;const load=()=>{if(accountId)void catalog(accountId).then(a=>{if(live){setItems(a);setFailed(false)}}).catch(()=>{if(live)setFailed(true)})};load();window.addEventListener(EVENT,load);return()=>{live=false;window.removeEventListener(EVENT,load)}},[accountId]);
 return {items,failed};
}
export function CommercialObjections({conversationId,initial,compact=false}:{conversationId:string;initial?:ObjectionEntry[];compact?:boolean}){
 const {accountId,user,canSendMessages}=useAuth();const {items,failed:catalogFailed}=useObjectionCatalog();
 const [entries,setEntries]=useState<ObjectionEntry[]>(initial??[]),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false),[ready,setReady]=useState(initial!==undefined);
 const load=useCallback(async()=>{if(!accountId||!user?.id)return;try{const {data,error}=await createClient().from("conversation_objections").select("id,objection_id,created_at,resolved_at").eq("account_id",accountId).eq("conversation_id",conversationId).order("created_at",{ascending:false});if(error)throw error;setEntries((data??[]) as ObjectionEntry[]);setReady(true);setError(false)}catch{setError(true)}},[accountId,user?.id,conversationId]);
 useEffect(()=>{if(initial!==undefined){setEntries(initial);setReady(true)}else void load()},[initial,load]);
 useEffect(()=>{if(open)void load()},[open,load]);
 const active=entries.filter(x=>!x.resolved_at);const history=entries.filter(x=>x.resolved_at);
 const label=(x:ObjectionEntry)=>items.find(o=>o.id===x.objection_id)?.label??x.label??"Objeción";
 async function toggle(o:ObjectionOption){if(!accountId||!user?.id||!canSendMessages||busy||!ready)return;setBusy(true);try{
 const db=createClient();const current=active.find(x=>x.objection_id===o.id);
 const res=current?await db.from("conversation_objections").update({resolved_at:new Date().toISOString(),resolved_by:user.id}).eq("id",current.id).is("resolved_at",null).select("id").single():await db.from("conversation_objections").insert({account_id:accountId,conversation_id:conversationId,objection_id:o.id}).select("id").single();
 if(res.error)throw res.error;await load();window.dispatchEvent(new Event(EVENT));toast.success(current?"Objeción marcada como superada":"Objeción registrada");
 }catch{toast.error("No se pudo guardar la objeción. Reintentá.");await load()}finally{setBusy(false)}}
 return <div className={"min-w-0 "+(compact?"mt-0.5":"mt-1.5")}>
 <button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)} className={"flex w-full items-center justify-between gap-1 rounded-md border border-input bg-background px-2 text-left text-xs "+(compact?"h-6 py-0":"py-1")}><span className="min-w-0 truncate"><b>Objeciones</b>{ready?" · "+active.length:" · …"}</span><ChevronDown className={"size-3.5 shrink-0 "+(open?"rotate-180":"")}/></button>
 {!!active.length&&(!compact||open)&&<div className="mt-1 flex flex-wrap gap-1">{active.map(x=><span key={x.id} className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300">{label(x)}</span>)}</div>}
 {open&&<div className="mt-1 max-h-40 space-y-1 overflow-y-auto rounded-md border border-border bg-card p-2">
 {(error||catalogFailed)&&<p role="alert" className="text-xs text-destructive">No se pudieron cargar las objeciones. <button type="button" onClick={()=>{invalidateObjections();void load()}} className="underline">Reintentar</button></p>}
 {!ready&&<p className="text-xs text-muted-foreground">Cargando…</p>}
 {items.filter(o=>o.active||active.some(x=>x.objection_id===o.id)).map(o=><label key={o.id} className="flex items-start gap-2 py-1 text-xs"><input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={active.some(x=>x.objection_id===o.id)} disabled={!ready||busy||!canSendMessages||error} onChange={()=>void toggle(o)}/><span>{o.label}{!o.active?" (desactivada)":""}</span></label>)}
 <p className="text-[10px] text-muted-foreground">Desmarcar registra la objeción como superada.</p>
 {!!history.length&&<details className="border-t pt-1 text-xs"><summary className="cursor-pointer font-medium">Historial ({history.length})</summary>{history.map(x=><div key={x.id} className="py-1 text-muted-foreground">{label(x)} · {new Date(x.resolved_at!).toLocaleDateString("es-AR")}</div>)}</details>}
 <button type="button" onClick={()=>setOpen(false)} className="w-full rounded-md bg-muted px-2 py-1.5 text-xs font-semibold">Cerrar</button>
 </div>}
 </div>
}
