"use client";
import Link from "next/link";
import {Bell,MessageSquare,UsersRound} from "lucide-react";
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
