"use client";
import {useCallback,useEffect,useRef,useState,useId} from "react";
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from "@/components/ui/dialog";
import {stageNoteQuestion,validStageNote} from "@/lib/inbox/stage-note";

type Request={name:string;question:string;scope:string;resolve:(value:string|null)=>void;timer?:ReturnType<typeof setTimeout>};

// A CRM dialog avoids native browser prompts from select change events (in
// particular when returning from the iOS native picker or in standalone mode).
export function useStageNote(scope=""){
 const pending=useRef<Request|null>(null);
 const [request,setRequest]=useState<Request|null>(null);
 const [note,setNote]=useState("");
 const fieldId=useId();
 const finish=useCallback((value:string|null)=>{
  const current=pending.current;
  if(!current)return;
  pending.current=null;
  clearTimeout(current.timer);
  setRequest(null);
  setNote("");
  current.resolve(value);
 },[]);
 useEffect(()=>()=>{const current=pending.current;if(current){pending.current=null;clearTimeout(current.timer);current.resolve(null)}},[scope]);
 const ask=useCallback((name?:string):Promise<string|null>=>{
  const question=stageNoteQuestion(name);
  if(pending.current)return Promise.resolve(null);
  if(!question||!name)return Promise.resolve("");
  return new Promise(resolve=>{
   const next:Request={name,question,scope,resolve};
   pending.current=next;
   setNote("");
   next.timer=setTimeout(()=>{if(pending.current===next)setRequest(next)},80);
  });
 },[scope]);
 const dialog=<Dialog open={!!request&&request.scope===scope} onOpenChange={open=>{if(!open)finish(null)}}>
  <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto gap-3 sm:max-w-sm" showCloseButton={false}>
   <DialogHeader><DialogTitle>{request?.name}</DialogTitle><DialogDescription>Nota obligatoria para guardar la etapa.</DialogDescription></DialogHeader>
   <form className="space-y-3" onSubmit={event=>{event.preventDefault();event.stopPropagation();if(validStageNote(note))finish(note.trim())}}>
    <label htmlFor={fieldId} className="block text-sm font-medium">{request?.question}</label>
    <textarea id={fieldId} rows={3} maxLength={2000} value={note} onChange={event=>setNote(event.target.value)} placeholder="Escribí una nota..." className="block w-full min-h-24 rounded-md border border-input bg-background p-2 text-base leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm" required/>
    <div className="flex items-center justify-end gap-2">
     <button type="button" onClick={()=>finish(null)} className="min-h-11 rounded-md border border-border px-3 text-sm font-medium">Cancelar</button>
     <button type="submit" disabled={!validStageNote(note)} className="min-h-11 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">Guardar etapa</button>
    </div>
   </form>
  </DialogContent>
 </Dialog>;
 return {ask,dialog};
}
