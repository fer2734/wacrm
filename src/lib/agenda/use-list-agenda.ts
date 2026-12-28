"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
type Agenda={contacts:Record<string,string>;phones:Record<string,string>;assignedContacts:Record<string,string>};
const empty:Agenda={contacts:{},phones:{},assignedContacts:{}};
export function agendaPhone(value?:string|null){const digits=(value||"").replace(/\D/g,"").replace(/^(549|54)([0-9]{10})$/,"$2");return digits.length>=8&&digits.length<=15?digits:"";}
export function useListAgenda(accountId?:string|null,userId?:string|null,team=false){
 const identity=accountId&&userId?accountId+":"+userId+":"+team:"";
 const [snapshot,setSnapshot]=useState<{identity:string;data:Agenda}>({identity:"",data:empty});
 useEffect(()=>{
  if(!accountId||!userId)return;
  let live=true,running=false,rerun=false;
  const refresh=async()=>{if(!live||document.visibilityState!=="visible")return;if(running){rerun=true;return;}running=true;try{
   const db=createClient(),next:Agenda={contacts:{},phones:{},assignedContacts:{}};
   for(let i=0;;i+=500){let query=db.from("advisor_tasks").select("id,user_id,contact_id,client_phone,starts_at").eq("account_id",accountId).eq("completed",false);if(!team)query=query.eq("user_id",userId);const {data,error}=await query.order("starts_at").order("id").range(i,i+499);if(error)throw error;
    for(const task of data||[]){if(task.contact_id){const key=task.user_id+":"+task.contact_id;if(!next.assignedContacts[key])next.assignedContacts[key]=task.starts_at;if(task.user_id===userId&&!next.contacts[task.contact_id])next.contacts[task.contact_id]=task.starts_at;}else if(task.user_id===userId){const phone=agendaPhone(task.client_phone);if(phone&&!next.phones[phone])next.phones[phone]=task.starts_at;}}
    if(!data||data.length<500)break;
   }
   if(live)setSnapshot(previous=>previous.identity===identity&&JSON.stringify(previous.data)===JSON.stringify(next)?previous:{identity,data:next});
  }catch{}finally{running=false;if(rerun&&live){rerun=false;void refresh();}}};
  void refresh();const timer=setInterval(refresh,60000);window.addEventListener("wacrm-agenda-changed",refresh);window.addEventListener("focus",refresh);
  const change=(event:Event)=>{const t=(event as CustomEvent).detail?.table;if(["*","agenda_row","advisor_tasks"].includes(t))void refresh();};window.addEventListener("wacrm:cache-change",change);
  return()=>{live=false;clearInterval(timer);window.removeEventListener("wacrm-agenda-changed",refresh);window.removeEventListener("focus",refresh);window.removeEventListener("wacrm:cache-change",change);};
 },[accountId,userId,identity,team]);
 return snapshot.identity===identity?snapshot.data:empty;
}
