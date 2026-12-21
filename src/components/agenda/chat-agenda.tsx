"use client";
import {useState,useEffect} from "react";
import {useAuth} from "@/hooks/use-auth";
import {createClient} from "@/lib/supabase/client";
import {agendaPhone} from "@/lib/agenda/use-list-agenda";
import {Dialog,DialogContent,DialogHeader,DialogTitle} from "@/components/ui/dialog";
import {TaskEditor,taskTitle,type AgendaTask} from "./task-editor";
type Props={open:boolean;onOpenChange:(v:boolean)=>void;contact?:{id:string|null;name?:string|null;phone?:string|null}|null};
export function ChatAgenda(props:Props){
 if(!props.open||!props.contact)return null;
 return <Chooser key={props.contact.id||props.contact.phone} {...props}/>;
}
function Chooser({contact,onOpenChange}:Props){
 const {user,accountId}=useAuth();
 const [tasks,setTasks]=useState<AgendaTask[]|null>(null);
 const [editing,setEditing]=useState<AgendaTask|null|undefined>();
 const [failed,setFailed]=useState(false);
 const [retry,setRetry]=useState(0);
 const id=contact?.id,phone=agendaPhone(contact?.phone);
 useEffect(()=>{
  let live=true;
  if(!accountId||!user?.id)return;
  async function run(){
   const found:AgendaTask[]=[];
   for(let offset=0;;offset+=500){
    const {data,error}=await createClient().from("advisor_tasks").select("*").eq("account_id",accountId).eq("user_id",user!.id).eq("completed",false).order("starts_at").order("id").range(offset,offset+499);
    if(!live)return;
    if(error)throw error;
    for(const t of data||[])if(id&&t.contact_id?t.contact_id===id:phone&&agendaPhone(t.client_phone)===phone)found.push(t);
    if(!data||data.length<500)break;
   }
   setTasks(found);if(!found.length)setEditing(null);
  }
  void run().catch(()=>{if(live)setFailed(true)});
  return()=>{live=false};
 },[id,phone,accountId,user?.id,retry]);
 if(editing!==undefined)return <TaskEditor open onOpenChange={onOpenChange} task={editing} contact={editing?null:contact}/>;
 return <Dialog open onOpenChange={onOpenChange}><DialogContent className="max-w-sm"><DialogHeader><DialogTitle>Agenda de {contact?.name||contact?.phone||"cliente"}</DialogTitle></DialogHeader>
 {failed?<button onClick={()=>{setFailed(false);setRetry(n=>n+1)}}>No se pudo cargar. Reintentar</button>:!tasks?"Consultando agenda…":<>
 <div className="max-h-[50vh] space-y-2 overflow-y-auto">{tasks.map(t=><button type="button" key={t.id} className="block w-full rounded-lg border p-3 text-left text-sm hover:bg-muted" onClick={()=>setEditing(t)}><strong>Editar · {new Date(t.starts_at).toLocaleString("es-AR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Argentina/Buenos_Aires"})}</strong><div>{taskTitle(t)}</div></button>)}</div>
 <button type="button" className="rounded-lg bg-primary p-2 text-primary-foreground" onClick={()=>setEditing(null)}>+ Nueva actividad</button></>}
 </DialogContent></Dialog>
}
