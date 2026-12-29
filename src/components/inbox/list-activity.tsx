import {elapsedDays} from "@/lib/whatsapp-display";
import {formatInboxDate as date} from "@/lib/inbox/inbox-export";
function tone(value:string|null|undefined,now:number){const age=value?(now-Date.parse(value))/86400000:0;return age>=3?"text-red-600 dark:text-red-400":age>=2?"text-amber-700 dark:text-amber-300":"text-muted-foreground";}
export function ListActivity({messageAt,stageAt,agendaAt,now=Date.now()}:{messageAt?:string|null;stageAt?:string|null;agendaAt?:string|null;now?:number}){
 const formattedStage=date(stageAt),formattedAgenda=date(agendaAt);
 const line=(label:string,value:string|null|undefined,formatted:string,title:string)=><div className="flex flex-wrap items-baseline gap-x-1" title={title}><span className="font-medium">{label}</span><span className="tabular-nums">{formatted||"Sin registro"}</span>{formatted&&<span className={"font-semibold "+tone(value,now)}>· {elapsedDays(value,now)}</span>}</div>;
 return <div className="mt-0.5 space-y-0.5 text-[11px] leading-tight text-muted-foreground">

 {line("Última etapa:",stageAt,formattedStage,"Última actualización o confirmación de etapa comercial")}
 {formattedAgenda&&<div className={"flex flex-wrap items-baseline gap-x-1 font-medium "+(Date.parse(agendaAt!)<=now?"text-red-600 dark:text-red-400":"text-primary")} title="Actividad pendiente de agenda"><span>⏰ Agenda:</span><span className="tabular-nums">{formattedAgenda}</span></div>}
 </div>;
}
