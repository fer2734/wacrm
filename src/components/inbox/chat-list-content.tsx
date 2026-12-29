"use client";
import {CopyPhone} from "@/components/inbox/sales-month";
import type {ReactNode} from "react";
import {stageTone} from "@/lib/whatsapp-display";
import {ListActivity} from "./list-activity";
export const CHAT_LIST_ROW_CLASS="flex w-full items-start gap-2 border-b border-border/60 px-2 py-1 lg:px-3 lg:py-0.5 text-left transition-colors hover:bg-muted/70";
export function ChatListStage({name}:{name:string}){return <span className="wa-stage max-w-full break-words rounded px-1.5 py-0.5 text-[11px] font-medium" data-tone={stageTone(name)}>{name}</span>;}
export function ChatListContent({name,phone,avatarUrl,preview,unread,messageAt,stageAt,firstAt,agendaAt,now,nameExtra,children}:{name:string;phone?:string|null;avatarUrl?:string|null;preview?:string|null;unread:number;messageAt?:string|null;stageAt?:string|null;firstAt?:string|null;agendaAt?:string|null;now?:number;nameExtra?:ReactNode;children?:ReactNode}){
 const initials=name.trim().split(/\s+/).slice(0,2).map(p=>p[0]?.toUpperCase()).join("")||"?";
 return <>
 <span aria-hidden="true" className="mt-0.5 grid size-7 shrink-0 place-items-center overflow-hidden rounded-full bg-[#dfece8] text-xs font-normal text-[#176b59] dark:bg-[#29443f] dark:text-[#bce7db]">{avatarUrl?<img src={avatarUrl} alt="" className="size-full object-cover"/>:initials}</span>
 <div className="min-w-0 flex-1">
 <div className="flex min-w-0 items-center gap-1"><span title={name} className="min-w-0 flex-1 truncate text-[13px] leading-4 font-bold">{name}</span>{unread>0&&<span className="ml-auto inline-grid min-w-5 shrink-0 place-items-center rounded-full bg-[#087f63] px-1.5 py-0.5 text-[11px] font-semibold text-white" aria-label={unread+" mensajes sin leer"}>{unread}</span>}{nameExtra}</div>
 {phone&&<div className="flex items-center gap-1.5"><span className="flex min-w-0 items-center gap-0.5 text-[13px] leading-4 font-bold tabular-nums text-muted-foreground"><span className="truncate">{phone}</span><CopyPhone phone={phone}/></span></div>}
 <div className="mt-0.5 flex min-w-0 flex-wrap gap-1">{children}</div>
 <ListActivity messageAt={messageAt} stageAt={stageAt} firstAt={firstAt} agendaAt={agendaAt} now={now}/>
 </div>
 </>;
}
