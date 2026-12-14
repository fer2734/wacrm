"use client";
import { useState, useRef } from "react";
import { FileText, Loader2, Copy } from "lucide-react";
import { loadMediaBlob } from "@/lib/media/blob-cache";
import { toast } from "sonner";
const MAX=16*1024*1024;
export function AudioTranscription({src,load}:{src?:string|null;load?:()=>Promise<Blob>}){
 const [text,setText]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const pending=useRef(false);
 async function transcribe(){
  if(pending.current||(!src&&!load))return;
  pending.current=true;setBusy(true);setError("");
  try{
   const blob=load?await load():await loadMediaBlob(src!);
   if(!blob.size||blob.size>MAX)throw new Error("El audio debe tener entre 1 byte y 16 MB.");
   const res=await fetch("/api/ai/transcribe",{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:blob,cache:"no-store",signal:AbortSignal.timeout(240000)});
   const data=await res.json().catch(()=>null);
   if(!res.ok||typeof data?.text!=="string")throw new Error(data?.error||"No se pudo transcribir el audio. Probá nuevamente.");
   setText(data.text);
  }catch(e){setError(e instanceof Error&&e.name!=="TimeoutError"?e.message:"La transcripción tardó demasiado. Probá con un audio más corto.");}
  finally{pending.current=false;setBusy(false);}
 }
 if(!src&&!load)return null;
 return <div className="mt-1 min-w-0 text-xs">
 {text===null?<button type="button" onClick={()=>void transcribe()} disabled={busy} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-current/20 px-2 py-1 hover:bg-black/5 disabled:opacity-60">{busy?<Loader2 className="size-3.5 animate-spin"/>:<FileText className="size-3.5"/>}{busy?"Transcribiendo…":"Transcribir"}</button>:
 <div className="mt-1 rounded-md border border-current/15 bg-background/50 p-2 text-foreground"><div className="mb-1 flex items-center justify-between gap-2"><span className="font-medium text-muted-foreground">Transcripción automática</span>{text&&<button type="button" title="Copiar transcripción" aria-label="Copiar transcripción" onClick={()=>void navigator.clipboard.writeText(text).then(()=>toast.success("Texto copiado")).catch(()=>toast.error("Seleccioná el texto para copiarlo"))}><Copy className="size-3.5"/></button>}</div><p className="select-text whitespace-pre-wrap break-words">{text||"No se detectó voz."}</p></div>}
 {error&&<p role="alert" className="mt-1 text-destructive">{error}</p>}
 </div>;
}
