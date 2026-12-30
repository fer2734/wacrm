"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {ChevronDown,FileText,History} from "lucide-react";
type SharedRow={id:string;source_name:string;body:string;kind:string;from_me:boolean;has_media:boolean;sent_at:string;shared_at:string;transcription:string|null};
const PAGE=60;
const fmt=(date:string)=>new Date(date).toLocaleString("es-AR",{timeZone:"America/Argentina/Salta",dateStyle:"short",timeStyle:"short"});
function SharedMedia({row}:{row:SharedRow}){
 const [load,setLoad]=useState(false);
 const [failed,setFailed]=useState(false);
 const url="/api/private-wa/shared-media?id="+encodeURIComponent(row.id);
 const kind=row.kind;
 if(failed)return <span className="text-xs text-muted-foreground">Archivo no disponible en el origen. <button type="button" className="underline" onClick={()=>{setFailed(false);setLoad(false);}}>Reintentar</button></span>;
 if(!load)return <button type="button" className="flex items-center gap-1 rounded border px-2 py-1 text-xs" onClick={()=>setLoad(true)}><FileText className="size-3"/>{kind==="ptt"||kind==="audio"?"Reproducir audio":kind==="image"?"Ver imagen":kind==="video"?"Ver video":"Abrir archivo"}</button>;
 if(kind==="ptt"||kind==="audio")return <audio controls preload="metadata" className="max-w-full" src={url} onError={()=>setFailed(true)}/>;
 if(kind==="image"||kind==="sticker")return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Imagen del historial derivado" loading="lazy" className="max-h-64 max-w-full rounded object-contain" onError={()=>setFailed(true)}/></a>;
 if(kind==="video")return <video controls preload="metadata" className="max-h-64 max-w-full rounded" src={url} onError={()=>setFailed(true)}/>;
 return <a className="text-xs underline" href={url} target="_blank" rel="noreferrer">Abrir o descargar archivo</a>;
}
export function SharedPrivateHistory({conversationId}:{conversationId:string}){
 const [rows,setRows]=useState<SharedRow[]>([]),[open,setOpen]=useState(false),[available,setAvailable]=useState(false),[loaded,setLoaded]=useState(false),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 const db=createClient();
 const query=(offset:number)=>db.from("private_wa_shared_history").select("id,source_name,body,kind,from_me,has_media,sent_at,shared_at,transcription").eq("conversation_id",conversationId).order("sent_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+PAGE-1);
 // Only check whether shared history exists; don't fetch its bodies/audio
 // metadata until the advisor explicitly expands it.
 useEffect(()=>{let live=true;const controller=new AbortController();setError(false);
 void (async()=>{try{const {data,error:e}=await db.from("private_wa_shared_history").select("id").eq("conversation_id",conversationId).limit(1).abortSignal(controller.signal);if(e)throw e;if(live)setAvailable(!!data?.length);}catch{if(live)setError(true);}})();
 return()=>{live=false;controller.abort();};},[conversationId,retry,db]);
 useEffect(()=>{if(!open||!available||loaded)return;let live=true;const controller=new AbortController();setBusy(true);setError(false);
 void (async()=>{try{const {data,error:e}=await query(0).abortSignal(controller.signal);if(e)throw e;if(live){setRows((data??[]) as SharedRow[]);setMore((data??[]).length===PAGE);setLoaded(true);}}catch{if(live)setError(true);}finally{if(live)setBusy(false);}})();return()=>{live=false;controller.abort();};},[open,available,loaded,conversationId,retry]);
 async function older(){if(busy)return;setBusy(true);try{const {data,error:e}=await query(rows.length);if(e)throw e;setRows(prev=>[...prev,...(data??[]) as SharedRow[]]);setMore((data??[]).length===PAGE);}catch{setError(true);}finally{setBusy(false);}}
 if(error&&!rows.length)return <div className="mb-2 rounded border p-2 text-xs text-muted-foreground">No se pudo consultar el historial derivado. <button type="button" className="underline" onClick={()=>setRetry(v=>v+1)}>Reintentar</button></div>;
 if(!available)return null;
 return <section className="mb-3 rounded-lg border bg-card text-xs">
 <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><History className="size-4 shrink-0 text-primary"/><span className="flex-1">Historial derivado de WhatsApp privado · Solo lectura</span><ChevronDown className={"size-4 "+(open?"rotate-180":"")}/></button>
 {open&&<div className="space-y-2 border-t p-2"><p className="text-center text-muted-foreground">Mensajes originales compartidos por el asesor. No fueron reenviados al cliente.</p>{busy&&!loaded&&<p className="text-center text-muted-foreground">Cargando historial…</p>}{more&&<button type="button" disabled={busy} className="mx-auto block rounded border px-3 py-1" onClick={()=>void older()}>{busy?"Cargando…":"Cargar mensajes anteriores"}</button>}{error&&<p className="text-center text-muted-foreground">No se pudieron cargar más mensajes.</p>}{[...rows].reverse().map(row=><div key={row.id} className={"flex "+(row.from_me?"justify-end":"justify-start")}><div className={"max-w-[85%] min-w-0 space-y-1 rounded-lg px-2.5 py-1.5 "+(row.from_me?"bg-primary/10":"bg-muted")}><div className="text-[10px] text-muted-foreground">{row.from_me?row.source_name:"Cliente"} · {fmt(row.sent_at)}</div>{row.has_media&&<SharedMedia row={row}/>}{row.body&&<p className="whitespace-pre-wrap break-words">{row.body}</p>}{row.transcription&&<details><summary className="cursor-pointer text-muted-foreground">Transcripción guardada</summary><p className="whitespace-pre-wrap break-words">{row.transcription}</p></details>}</div></div>)}</div>}
 <div className="border-t px-2 py-1 text-center text-[10px] text-muted-foreground">Fin del historial derivado · Continuá la gestión debajo</div></section>;
}
