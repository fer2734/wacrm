"use client";
import {useCallback,useEffect,useState} from "react";
import Link from "next/link";
import {RefreshCw,ChevronRight} from "lucide-react";
import {useAuth} from "@/hooks/use-auth";
import {createClient} from "@/lib/supabase/client";
type Summary={today:number;last7:number;last30:number;month:number;previous:number;no_stage:number;review:number;interested:number;near_close:number;unread:number;overdue:number;agenda_today:number;next_week:number;active:number};
const nf=new Intl.NumberFormat("es-AR");
function Tile({label,value,href,urgent=false}:{label:string;value:number;href:string;urgent?:boolean}){
 return <Link href={href} className={"relative min-w-0 rounded-lg border bg-card px-2 py-1.5 hover:bg-muted "+(urgent&&value>0?"border-amber-500/70":"border-border")}><span className="block pr-2 text-[11px] leading-tight text-muted-foreground">{label}</span><strong className={"block text-xl leading-tight tabular-nums "+(urgent&&value>0?"text-amber-600 dark:text-amber-400":"text-foreground")}>{nf.format(value)}</strong><ChevronRight className="absolute bottom-2 right-1.5 size-3 text-muted-foreground"/></Link>
}
export default function MyPanel(){
 const {user,accountId}=useAuth();const [data,setData]=useState<Summary|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false);
 const refresh=useCallback(async()=>{if(!user?.id||!accountId)return;setBusy(true);try{const {data,error}=await createClient().rpc("valle_my_panel");if(error||!data)throw Error("summary unavailable");setData(data as Summary);setError(false)}catch{setError(true)}finally{setBusy(false)}},[user?.id,accountId]);
 useEffect(()=>{let timer:ReturnType<typeof setTimeout>;const run=()=>{if(document.visibilityState!=="visible")return;clearTimeout(timer);timer=setTimeout(()=>void refresh(),100)};run();const interval=setInterval(run,60000);window.addEventListener("focus",run);window.addEventListener("wacrm-agenda-changed",run);window.addEventListener("wacrm:sales-stage-changed",run);return()=>{clearTimeout(timer);clearInterval(interval);window.removeEventListener("focus",run);window.removeEventListener("wacrm-agenda-changed",run);window.removeEventListener("wacrm:sales-stage-changed",run)}},[refresh]);
 return <div className="mx-auto max-w-5xl space-y-2"><header className="flex items-center justify-between gap-2"><div><h1 className="text-lg font-bold leading-tight">Mi panel comercial</h1><p className="text-[11px] text-muted-foreground">Tu cartera, agenda y actividad</p></div><button type="button" className="rounded-lg border p-2" aria-label="Actualizar indicadores" onClick={()=>void refresh()}><RefreshCw className={"size-4 "+(busy?"animate-spin":"")}/></button></header>
 {error&&<p role="alert" className="text-xs text-destructive">No se pudo actualizar el panel. {data?"Se muestran los últimos datos disponibles.":"Volvé a intentar."}</p>}
 {!data?<p className="p-5 text-sm text-muted-foreground">{error?"Sin datos disponibles":"Cargando indicadores…"}</p>:<>
 <section><h2 className="mb-1 text-xs font-semibold">Pendientes y oportunidades</h2><div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
 <Tile label="Sin estado" value={data.no_stage} href="/seguimiento" urgent/><Tile label="Revisar +48 h" value={data.review} href="/inbox" urgent/><Tile label="Sin leer" value={data.unread} href="/inbox" urgent/>
 <Tile label="Interesados" value={data.interested} href="/seguimiento"/><Tile label="Próximos a cierre" value={data.near_close} href="/seguimiento"/><Tile label="Cartera activa" value={data.active} href="/seguimiento"/>
 </div></section>
 <section><h2 className="mb-1 text-xs font-semibold">Mi agenda</h2><div className="grid grid-cols-3 gap-1.5"><Tile label="Vencidas" value={data.overdue} href="/agenda" urgent/><Tile label="Hoy pendientes" value={data.agenda_today} href="/agenda"/><Tile label="Próximos 7 días" value={data.next_week} href="/agenda"/></div></section>
 <section><h2 className="mb-1 text-xs font-semibold">Clientes nuevos</h2><div className="grid grid-cols-3 gap-1.5"><Tile label="Hoy" value={data.today} href="/seguimiento"/><Tile label="Últimos 7 días" value={data.last7} href="/seguimiento"/><Tile label="Últimos 30 días" value={data.last30} href="/seguimiento"/><Tile label="Este mes" value={data.month} href="/seguimiento"/><Tile label="Mes anterior" value={data.previous} href="/seguimiento"/></div><p className="mt-1 text-[10px] leading-tight text-muted-foreground">Cartera asignada actual y consultas privadas identificadas como comerciales; fecha del primer ingreso registrado. Los chats personales no se incluyen.</p></section>
 <nav className="grid grid-cols-2 gap-1.5 text-xs"><Link href="/inbox" className="rounded-md border p-2 text-center font-semibold">Bandeja general</Link><Link href="/private-whatsapp" className="rounded-md border p-2 text-center font-semibold">Mi WhatsApp</Link></nav>
 </>}</div>
}
