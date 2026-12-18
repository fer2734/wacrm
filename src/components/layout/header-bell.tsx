"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {useAuth} from "@/hooks/use-auth";
import {createClient} from "@/lib/supabase/client";
import {Bell,MessageSquare,UsersRound,CalendarDays} from "lucide-react";
import {useTotalUnread} from "@/hooks/use-total-unread";
import {useUnreadNotifications} from "@/hooks/use-unread-notifications";
import {useInternalUnread} from "@/hooks/use-internal-unread";
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem,DropdownMenuSeparator} from "@/components/ui/dropdown-menu";
export function HeaderBell(){
 const inbox=useTotalUnread("header"),notifications=useUnreadNotifications("header"),counts=useInternalUnread("header");
 const team=Object.values(counts).reduce((a,b)=>a+b,0),total=inbox+notifications+team;
 const items=[{href:"/inbox",label:"Mensajes de clientes",count:inbox,icon:MessageSquare},{href:"/chat-interno",label:"Chat interno",count:team,icon:UsersRound},{href:"/notifications",label:"Notificaciones",count:notifications,icon:Bell}];
 return <DropdownMenu><DropdownMenuTrigger aria-label={total?"Mensajes y notificaciones: "+total+" pendientes":"Mensajes y notificaciones"} title="Mensajes y notificaciones" className="relative flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"><Bell className="size-5"/>{total>0&&<span className="absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">{total>99?"99+":total}</span>}</DropdownMenuTrigger><DropdownMenuContent align="end" sideOffset={6} className="w-64 max-w-[calc(100vw-1rem)]"><div className="px-3 py-2"><p className="text-sm font-semibold">Mensajes y notificaciones</p><p className="text-xs text-muted-foreground">{total?total+" pendientes":"Estás al día"}</p></div><DropdownMenuSeparator/>{items.map(({href,label,count,icon:Icon})=><DropdownMenuItem key={href} render={<Link href={href}/>} className="gap-2 py-2.5"><Icon className="size-4"/><span className="flex-1">{label}</span>{count>0&&<span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">{count>99?"99+":count}</span>}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>;
}

export function HeaderAgenda(){
 const {user,accountId}=useAuth(),userId=user?.id;
 const [result,setResult]=useState<{key:string;count:number}|null>(null);
 const key=accountId+":"+userId;
 useEffect(()=>{if(!accountId||!userId)return;let cancelled=false,version=0,busy=false;const db=createClient();
 const load=async()=>{if(busy||cancelled||document.visibilityState!=="visible")return;busy=true;try{const seq=++version;const {count,error}=await db.from("advisor_tasks").select("id",{count:"exact",head:true}).eq("account_id",accountId).eq("user_id",userId).eq("completed",false);if(!cancelled&&!error&&seq===version)setResult({key,count:count??0});}finally{busy=false;}};
 const sync=()=>void load();sync();window.addEventListener("wacrm-agenda-changed",sync);window.addEventListener("focus",sync);const timer=window.setInterval(()=>{if(document.visibilityState==="visible")sync()},120000);
 return()=>{cancelled=true;window.clearInterval(timer);window.removeEventListener("wacrm-agenda-changed",sync);window.removeEventListener("focus",sync)};
 },[accountId,userId,key]);
 const count=result?.key===key?result.count:0;
 return <Link href="/agenda" aria-label={"Agenda: "+count+" actividades pendientes"} title="Mi agenda" className="relative flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"><CalendarDays className="size-5"/>{count>0&&<span className="absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-600 px-1 text-[10px] font-semibold text-white">{count>99?"99+":count}</span>}</Link>;
}
