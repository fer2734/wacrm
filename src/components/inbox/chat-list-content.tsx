"use client";
import type {ReactNode} from "react";
import {Copy} from "lucide-react";
import {toast} from "sonner";
import {stageTone} from "@/lib/whatsapp-display";
import {ListActivity} from "./list-activity";
export const CHAT_LIST_ROW_CLASS="flex w-full items-start gap-2 border-b border-border/60 px-2 py-1 lg:px-3 lg:py-1 text-left transition-colors hover:bg-muted/70";
export function ChatListStage({name}:{name:string}){return <span className="wa-stage max-w-full break-words rounded px-1.5 py-0.5 text-[10px] font-medium" data-tone={stageTone(name)}>{name}</span>;}
export function ChatListReview(){return <span className="inline-flex items-center gap-1.5 text-[10px] text-amber-600 dark:text-amber-400"><span aria-hidden="true" className="crm-review-heartbeat size-2 shrink-0 rounded-full bg-amber-500"/>Revisar estado</span>;}
export function ChatListContent({name,phone,avatarUrl,preview,unread,messageAt,stageAt,agendaAt,now,nameExtra,children}:{name:string;phone?:string|null;avatarUrl?:string|null;preview?:string|null;unread:number;messageAt?:string|null;stageAt?:string|null;agendaAt?:string|null;now?:number;nameExtra?:ReactNode;children?:ReactNode}){
 const initials=name.trim().split(/\s+/).slice(0,2).map(p=>p[0]?.toUpperCase()).join("")||"?";
 return <>
 <span aria-hidden="true" className="mt-0.5 grid size-7 shrink-0 place-items-center overflow-hidden rounded-full bg-[#dfece8] text-xs font-normal text-[#176b59] dark:bg-[#29443f] dark:text-[#bce7db]">{avatarUrl?<img src={avatarUrl} alt="" className="size-full object-cover"/>:initials}</span>
 <div className="min-w-0 flex-1">
 <div className="flex min-w-0 items-center gap-1"><span title={name} className="min-w-0 flex-1 truncate text-[13px] leading-4 font-bold lg:text-[12px]">{name}</span>{nameExtra}</div>
 {phone&&<div className="flex items-center gap-1.5"><span className="flex min-w-0 items-center gap-0.5 text-[13px] leading-4 font-bold lg:text-[12px] tabular-nums text-muted-foreground"><span className="truncate">{phone}</span><button type="button" className="inline-flex size-4 shrink-0 items-center justify-center text-primary" aria-label="Copiar teléfono" onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();void navigator.clipboard.writeText(phone).then(()=>toast.success("Teléfono copiado")).catch(()=>toast.error("No se pudo copiar"));}}><Copy className="size-3"/></button></span></div>}
 <div className="flex items-center gap-1.5"><span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{preview}</span>{unread>0&&<span className="ml-auto inline-grid min-w-5 shrink-0 place-items-center rounded-full bg-[#087f63] px-1.5 py-0.5 text-[10px] font-semibold text-white" aria-label={unread+" mensajes sin leer"}>{unread}</span>}</div>
 <ListActivity messageAt={messageAt} stageAt={stageAt} agendaAt={agendaAt} now={now}/>
 <div className="mt-0.5 flex min-w-0 flex-wrap gap-1">{children}</div>
 </div>
 </>;
}
