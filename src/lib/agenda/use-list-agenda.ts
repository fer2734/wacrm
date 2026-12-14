"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
type Agenda={contacts:Record<string,string>;phones:Record<string,string>};
const empty:Agenda={contacts:{},phones:{}};
export function agendaPhone(value?:string|null){const digits=(value||"").replace(/\D/g,"").replace(/^(549|54)([0-9]{10})$/,"$2");return digits.length>=8&&digits.length<=15?digits:"";}
export function useListAgenda(accountId?:string|null,userId?:string|null){
 const identity=accountId&&userId?accountId+":"+userId:"";
 const [snapshot,setSnapshot]=useState<{identity:string;data:Agenda}>({identity:"",data:empty});
 useEffect(()=>{
  if(!accountId||!userId)return;
  let live=true,running=false,rerun=false;
  const refresh=async()=>{if(!live||document.visibilityState!=="visible")return;if(running){rerun=true;return;}running=true;try{
   const db=createClient(),next:Agenda={contacts:{},phones:{}};
   for(let i=0;;i+=500){const {data,error}=await db.from("advisor_tasks").select("id,contact_id,client_phone,starts_at").eq("account_id",accountId).eq("user_id",userId).eq("completed",false).order("starts_at").order("id").range(i,i+499);if(error)throw error;
    for(const task of data||[]){if(task.contact_id){if(!next.contacts[task.contact_id])next.contacts[task.contact_id]=task.starts_at;}else{const phone=agendaPhone(task.client_phone);if(phone&&!next.phones[phone])next.phones[phone]=task.starts_at;}}
    if(!data||data.length<500)break;
   }
   if(live)setSnapshot({identity,data:next});
  }catch{}finally{running=false;if(rerun&&live){rerun=false;void refresh();}}};
  void refresh();const timer=setInterval(refresh,60000);window.addEventListener("wacrm-agenda-changed",refresh);window.addEventListener("focus",refresh);
  return()=>{live=false;clearInterval(timer);window.removeEventListener("wacrm-agenda-changed",refresh);window.removeEventListener("focus",refresh);};
 },[accountId,userId,identity]);
 return snapshot.identity===identity?snapshot.data:empty;
}
