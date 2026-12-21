"use client";
import {Fragment,useCallback,useEffect,useState,useRef} from "react";
import {createClient} from "@/lib/supabase/client";
import {useAuth} from "@/hooks/use-auth";
import {displayLocalPhone} from "@/lib/whatsapp/phone-utils";
import {stageSaved} from "@/lib/inbox/stage-note";
import {useStageNote} from "@/components/inbox/stage-note-dialog";
import {ChatAgenda} from "@/components/agenda/chat-agenda";
import {MonthEdit,MonthFilter,CopyPhone,monthName,months,matchesMonth,refKey,useMonths,stageError,names} from "./sales-month";
import {ChatOrder,compareDate} from "./chat-order";
import {ChatListStage} from "./chat-list-content";
import {toast} from "sonner";
import {MessageCircle,ChevronRight,ChevronDown,CalendarDays} from "lucide-react";
type Row={id:string;cid:string|null;cv:string|null;name:string;phone:string;line?:string;seller:string|null;stage:string;stageId?:string;at:string|null;first:string|null;editable:boolean;agenda?:string};
const clientKey=(r:Row)=>refKey(r.cid,r.line,r.id);
const fmt=(s?:string|null)=>s?new Date(s).toLocaleString("es-AR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Argentina/Buenos_Aires"}):"—";
const initial={q:"",seller:"all",month:"all",order:"stage-",box:"",expanded:[] as string[]};
const control="h-8 max-w-full rounded-md border bg-background px-2 text-xs";
export function SalesMatrix(){
 const {ask,dialog}=useStageNote();
 const db=createClient(),{accountId,user,canManageMembers}=useAuth(),values=useMonths();
 const [rows,setRows]=useState<Row[]>([]),[stages,setStages]=useState<{id:string;name:string}[]>([]),[boxes,setBoxes]=useState<{id:string;name:string}[]>([]),[sellers,setSellers]=useState<{user_id:string;full_name:string}[]>([]);
 const [state,set]=useState(initial),[ready,setReady]=useState(false),[loaded,setLoaded]=useState(false),[error,fail]=useState(false),[task,schedule]=useState<Row|null>(null),[busy,save]=useState("");
 const key="valle.matrix.2."+accountId+"."+user?.id,{box,expanded,q,month,order,seller}=state;
 const position=useRef(0),table=useRef<HTMLDivElement>(null),seq=useRef(0);
 function patch(p:Partial<typeof state>){set(old=>({...old,...p}))}
 useEffect(()=>{
  if(!user||!accountId)return;
  try{const item=JSON.parse(sessionStorage.getItem(key)||"null");if(item){set({...initial,...item.state});position.current=item.position||0}}catch{}
  setReady(true);
  void db.from("private_wa_inboxes").select("id,name").eq("account_id",accountId).eq("user_id",user.id).not("linked_number","is",null).then(({data})=>setBoxes(data||[]));
  if(canManageMembers)void db.from("profiles").select("user_id,full_name").eq("account_id",accountId).order("full_name").then(({data})=>setSellers(data||[]));
 },[user?.id,accountId,canManageMembers,key,db]);
 function remember(){try{sessionStorage.setItem(key,JSON.stringify({state,position:table.current?.scrollTop||0}))}catch{}}
 useEffect(()=>{if(ready)remember()},[state,ready]);
 const refresh=useCallback(async()=>{
  if(!accountId||!ready)return;
  const n=++seq.current;
  const [r,c]=await Promise.all([db.rpc("valle_matrix",{p_account:accountId,p_inbox:box||null}),db.from("pipeline_stages").select("id,name").order("position")]);
  if(n!==seq.current)return;
  fail(!!(r.error||c.error));setLoaded(true);if(r.error||c.error)return;
  setRows(r.data||[]);setStages(c.data||[]);
  if(position.current)requestAnimationFrame(()=>{if(table.current)table.current.scrollTop=position.current;position.current=0});
 },[db,accountId,ready,box]);
 useEffect(()=>{setLoaded(false);void refresh();const sync=()=>void refresh();const timer=setInterval(()=>{if(!document.hidden)sync()},60000);window.addEventListener("focus",sync);window.addEventListener("wacrm-agenda-changed",sync);window.addEventListener("wacrm:call-attempt-registered",sync);return()=>{seq.current++;clearInterval(timer);window.removeEventListener("focus",sync);window.removeEventListener("wacrm-agenda-changed",sync);window.removeEventListener("wacrm:call-attempt-registered",sync)}},[refresh]);
 const visible=rows.filter(r=>(box||seller==="all"||seller===(r.seller||"none"))&&matchesMonth(month,values[clientKey(r)])&&[r.name,r.phone,displayLocalPhone(r.phone)].join(" ").toLowerCase().includes(q.trim().toLowerCase())).sort((a,b)=>compareDate(order,order.startsWith("first")?a.first:a.at,order.startsWith("first")?b.first:b.at));
 const groups=box?[...stages,{id:"none",name:"Sin estado"}]:stages;
 const columns=month==="all"?[...Array.from(new Set([...months().slice(0,3),...visible.map(r=>values[clientKey(r)]).filter(Boolean)])).sort(),"none"]:[month];
 function href(stage:string,m=month,row?:Row){
 const p=new URLSearchParams({matrix:"1",stage:box?stage:stages.find(s=>s.name===stage)?.id||"none",month:m,seller:box?"all":seller,order,q});
 if(box){p.set("box",box);if(row)p.set("chat",row.id)}else if(row?.cv)p.set("c",row.cv);
 return (box?"/private-whatsapp":"/inbox")+"?"+p;
 }
 async function change(r:Row,name:string){
 const next=stages.find(s=>s.name===name);if(!next||busy)return;
 const chosenStage=name;const reason=await ask(chosenStage);if(reason===null)return;
 save(r.id);
 try{
 const res=r.cv?(reason?await db.rpc("valle_stage_note",{p_stage:next.id,p_note:reason,p_conversation:r.cv}):await db.rpc("set_conversation_stage",{p_conversation_id:r.cv,p_stage_id:next.id})):
 reason?await db.rpc("valle_private_stage_note",{p_account:accountId,p_linked:r.line,p_chat:r.id,p_stage:name,p_note:reason}):await db.from("private_wa_chats").update({stage:name,stage_confirmed:true,stage_reviewed_at:new Date().toISOString()}).match({account_id:accountId,user_id:user?.id,linked_number:r.line,chat_id:r.id}).select("chat_id").single();
 if(res.error)throw res.error;
 window.dispatchEvent(new Event("wacrm:sales-stage-changed"));await refresh();stageSaved(chosenStage,"Etapa guardada");
 }catch(e){toast.error(stageError(e))}finally{save("")}
 }
 function count(list:Row[],m:string){return list.filter(r=>matchesMonth(m,values[clientKey(r)])).length}
 return <section className="min-w-0 space-y-2">{dialog}
 <h1 className="text-lg font-bold">Etapas de venta</h1>
 <div className="flex flex-wrap items-center gap-2">
 <select className={control} value={box} aria-label="Bandeja" onChange={e=>{setRows([]);patch({box:e.target.value,seller:"all",expanded:[]})}}><option value="">Bandeja general</option>{boxes.map(b=><option key={b.id} value={b.id}>Privada · {b.name}</option>)}</select>
 {canManageMembers&&!box&&<select aria-label="Asesor" className={control} value={seller} onChange={e=>patch({seller:e.target.value})}><option value="all">Todos los asesores</option><option value="none">Sin asignar</option>{sellers.map(s=><option key={s.user_id} value={s.user_id}>{s.full_name}</option>)}</select>}
 <MonthFilter value={month} change={month=>patch({month})} values={values}/>
 <input className={control} placeholder="Nombre o teléfono" aria-label="Buscar cliente" value={q} onChange={e=>patch({q:e.target.value})}/>
 <div className="flex"><ChatOrder value={order} change={order=>patch({order})}/></div>
 <button className={control} onClick={()=>patch({expanded:expanded.length?[]:groups.map(g=>g.name)})}>{expanded.length?"Contraer todas":"Expandir todas"}</button>
 <button className={control} onClick={()=>set(initial)}>Limpiar filtros</button>
 </div>
 <p className="text-xs text-muted-foreground">La flecha despliega los clientes. La etapa y las cantidades abren la bandeja filtrada. Los meses indican el ingreso previsto.</p>
 {error?<button onClick={()=>void refresh()}>No se pudo cargar. Reintentar</button>:!loaded?<p>Cargando etapas…</p>:<div ref={table} className="max-h-[72dvh] overflow-auto rounded-lg border">
 <table className="w-full border-collapse text-center text-sm tabular-nums">
 <thead className="sticky top-0 z-10 bg-card shadow-sm"><tr><th className="p-2 text-left">Etapa comercial</th><th>Total</th>{columns.map(m=><th className="min-w-24 p-2" key={m}>{m==="none"?"Sin mes":monthName(m)}</th>)}</tr></thead>
 <tbody>{groups.map(g=>{
 const list=visible.filter(r=>r.stage===g.name),open=expanded.includes(g.name);
 return <Fragment key={g.id}><tr className="valle-stripe border-t">
 <td className="whitespace-nowrap text-left"><button type="button" className="inline-flex p-2 align-middle" aria-label={"Desplegar "+g.name} aria-expanded={open} onClick={()=>patch({expanded:open?expanded.filter(x=>x!==g.name):[...expanded,g.name]})}>{open?<ChevronDown size={17}/>:<ChevronRight size={17}/>}</button><a onClick={remember} href={href(g.name)} className="font-semibold hover:underline"><ChatListStage name={g.name}/></a></td>
 <td><a onClick={remember} href={href(g.name)} className="block p-2 font-bold text-primary hover:underline">{list.length}</a></td>
 {columns.map(m=><td key={m}><a onClick={remember} className="block p-2 hover:bg-primary/10 hover:underline" href={href(g.name,m)}>{count(list,m)}</a></td>)}</tr>
 {open&&<tr><td colSpan={columns.length+2} className="border-y bg-muted/30 p-2 text-left">
 {!list.length?<p className="p-2 text-xs">Sin clientes en esta etapa</p>:<div className="space-y-0.5">{list.map(r=><div key={r.id} className="valle-stripe flex flex-wrap items-center gap-2 rounded p-2 text-xs">
 <div className="min-w-44 flex-1"><a className="inline-flex items-center gap-1 font-bold text-primary hover:underline" onClick={remember} href={href(g.name,month,r)}><MessageCircle size={15}/>{r.name||"Abrir chat"}</a><div>{displayLocalPhone(r.phone)}{r.phone&&<CopyPhone phone={displayLocalPhone(r.phone)}/>}</div>{!box&&canManageMembers&&<small>{sellers.find(s=>s.user_id===r.seller)?.full_name||"Sin asignar"}</small>}</div>
 <div className="text-[11px]">Última etapa · {fmt(r.at)}<br/>Primer mensaje · {fmt(r.first)}</div>
 <select aria-label="Cambiar etapa" className={control} disabled={!r.editable||!!busy} value={r.stage} onChange={e=>void change(r,e.target.value)}>{r.stage==="Sin estado"&&<option disabled>Sin estado</option>}{names.map(s=><option key={s}>{s}</option>)}</select>
 <MonthEdit k={clientKey(r)} m={values[clientKey(r)]} disabled={!r.editable}/>
 <button className="inline-flex items-center gap-1 rounded border p-1.5" disabled={r.seller!==user?.id} title={r.seller!==user?.id?"Solo el asesor titular puede editar la agenda":"Abrir agenda"} onClick={()=>schedule(r)}><CalendarDays size={15}/>{r.agenda?fmt(r.agenda):"Agendar"}</button>
 </div>)}</div>}
 </td></tr>}</Fragment>})}</tbody>
 <tfoot className="border-t bg-muted font-bold"><tr><td className="p-2 text-left">Total</td><td>{visible.length}</td>{columns.map(m=><td key={m}>{count(visible,m)}</td>)}</tr></tfoot></table></div>}
 <ChatAgenda open={!!task} contact={task?{id:task.cid,name:task.name,phone:task.phone}:null} onOpenChange={v=>{if(!v)schedule(null)}}/>
 </section>
}
