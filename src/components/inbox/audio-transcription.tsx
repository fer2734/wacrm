"use client";
import { useState, useRef, useEffect } from "react";
import { FileText, Loader2, Copy, Pencil, Check, X, RefreshCw } from "lucide-react";
import { loadMediaBlob } from "@/lib/media/blob-cache";
import { toast } from "sonner";
const MAX=16*1024*1024;
const VERSION="small-es-valle-v3";
type Result={text:string|null;original?:string;corrected?:boolean;saved?:boolean;model?:string};
export function AudioTranscription({src,load,sourceKey}:{src?:string|null;load?:()=>Promise<Blob>;sourceKey:string}){
 const [result,setResult]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[draft,setDraft]=useState<string|null>(null);
 const pending=useRef(false);
 const endpoint="/api/ai/transcribe?source="+encodeURIComponent(sourceKey);
 useEffect(()=>{
  let active=true;const ac=new AbortController();
  fetch(endpoint,{cache:"no-store",signal:ac.signal}).then(async res=>{if(!res.ok)return;const data=await res.json();if(active&&typeof data?.text==="string")setResult(prev=>prev??data);}).catch(()=>{});
  return()=>{active=false;ac.abort();};
 },[endpoint]);
 async function transcribe(force=false){
  if(pending.current||(!src&&!load))return;
  const replaceCorrected=force&&!!result?.corrected;
  if(replaceCorrected&&!window.confirm("¿Volver a transcribir y reemplazar el texto corregido manualmente?"))return;
  pending.current=true;setBusy(true);setError("");
  try{
   if(!force){const existing=await fetch(endpoint,{cache:"no-store"});
   if(existing.ok){const data=await existing.json();if(typeof data?.text==="string"&&data.model===VERSION){setResult(data);return;}}}
   const blob=load?await load():await loadMediaBlob(src!);
   if(!blob.size||blob.size>MAX)throw new Error("El audio debe tener entre 1 byte y 16 MB.");
   const target=force?endpoint+"&force=1"+(replaceCorrected?"&replaceCorrected=1":""):endpoint;
   const res=await fetch(target,{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:blob,cache:"no-store",signal:AbortSignal.timeout(240000)});
   const data=await res.json().catch(()=>null);
   if(!res.ok||typeof data?.text!=="string")throw new Error(data?.error||"No se pudo transcribir el audio. Probá nuevamente.");
   setResult(data);
   if(force)toast.success("Audio retranscrito");
  }catch(e){setError(e instanceof Error&&e.name!=="TimeoutError"?e.message:"La transcripción tardó demasiado. Probá con un audio más corto.");}
  finally{pending.current=false;setBusy(false);}
 }
 async function save(){
  if(draft===null||!draft.trim()||pending.current)return;
  pending.current=true;setBusy(true);setError("");
  try{
   const res=await fetch(endpoint+"&model="+encodeURIComponent(result?.model||VERSION),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:draft}),cache:"no-store"});
   const data=await res.json().catch(()=>null);
   if(!res.ok||typeof data?.text!=="string")throw new Error(data?.error||"No se pudo guardar la corrección.");
   setResult(data);setDraft(null);toast.success("Corrección guardada");
  }catch(e){setError(e instanceof Error?e.message:"No se pudo guardar la corrección.");}
  finally{pending.current=false;setBusy(false);}
 }
 if(!src&&!load&&!result)return null;
 return <div className="mt-1 min-w-0 text-xs">
 {!result?<button type="button" onClick={()=>void transcribe()} disabled={busy} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-current/20 px-2 py-1 hover:bg-black/5 disabled:opacity-60">{busy?<Loader2 className="size-3.5 animate-spin"/>:<FileText className="size-3.5"/>}{busy?"Transcribiendo…":"Transcribir"}</button>:
 <div className="mt-1 rounded-md border border-current/15 bg-background/50 p-2 text-foreground">
 <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5"><span className="font-medium text-muted-foreground">{result.corrected?"Transcripción corregida":"Transcripción automática"}{result.saved?" · Guardada":""}{result.model===VERSION?" · Small":" · Modelo anterior"}</span><div className="flex shrink-0 items-center gap-2">
 {draft===null&&(src||load)&&<button type="button" title="Retranscribir audio" aria-label="Retranscribir audio" disabled={busy} onClick={()=>void transcribe(true)} className="inline-flex min-h-7 items-center gap-1 rounded border border-border px-1.5 py-0.5 hover:bg-muted disabled:opacity-50">{busy?<Loader2 className="size-3.5 animate-spin"/>:<RefreshCw className="size-3.5"/>}{busy?"Retranscribiendo…":"Retranscribir"}</button>}
 {result.saved&&draft===null&&<button type="button" disabled={busy} title="Corregir texto" aria-label="Corregir texto" onClick={()=>setDraft(result.text||"")}><Pencil className="size-3.5"/></button>}
 {result.text&&<button type="button" title="Copiar transcripción" aria-label="Copiar transcripción" onClick={()=>void navigator.clipboard.writeText(result.text!).then(()=>toast.success("Texto copiado")).catch(()=>toast.error("Seleccioná el texto para copiarlo"))}><Copy className="size-3.5"/></button>}</div></div>
 {draft!==null?<div className="space-y-1"><textarea value={draft} onChange={e=>setDraft(e.target.value)} maxLength={24000} rows={4} className="w-full resize-y rounded border border-border bg-background p-2" aria-label="Corregir transcripción"/><div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={()=>setDraft(null)} className="inline-flex items-center gap-1"><X className="size-3.5"/>Cancelar</button><button type="button" disabled={busy||!draft.trim()} onClick={()=>void save()} className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-primary-foreground"><Check className="size-3.5"/>Guardar</button></div></div>:<p className="select-text whitespace-pre-wrap break-words">{result.text||"No se detectó voz."}</p>}
 {result.corrected&&result.original!==undefined&&<details className="mt-1 text-muted-foreground"><summary>Ver texto original</summary><p className="select-text whitespace-pre-wrap break-words">{result.original||"No se detectó voz."}</p></details>}
 {!result.saved&&<p className="mt-1 text-destructive">No se pudo guardar en la base de datos. Copiá el texto antes de salir.</p>}
 </div>}
 {error&&<p role="alert" className="mt-1 text-destructive">{error}</p>}
 </div>;
}
