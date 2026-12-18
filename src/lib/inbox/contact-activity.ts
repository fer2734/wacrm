"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
export type ContactActivity={conversation_id:string;last_sent_at:string|null;source:"general"|"private"|null;next_followup_at:string|null;last_message_at?:string|null};
export async function loadContactActivity(ids:string[],signal?:AbortSignal):Promise<Record<string,ContactActivity>>{
 const unique=[...new Set(ids.filter(Boolean))].sort();const result:Record<string,ContactActivity>={};const db=createClient();
 for(let i=0;i<unique.length;i+=400){const query=db.rpc("valle_contact_activity_v2",{p_conversations:unique.slice(i,i+400)});const {data,error}=await (signal?query.abortSignal(signal):query);if(error)throw error;for(const row of (data||[]) as ContactActivity[])result[row.conversation_id]=row;}
 return result;
}
export function useContactActivity(ids:string[],identity:string,enabled=true){
 const key=[...new Set(ids.filter(Boolean))].sort().join(",");
 const [snapshot,setSnapshot]=useState<{identity:string;data:Record<string,ContactActivity>}>({identity:"",data:{}});
 useEffect(()=>{
  if(!enabled||!identity||!key)return;
  let cancelled=false,running=false,dirty=false,lastStarted=0,failures=0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const controller=new AbortController();
  const schedule=()=>{
   if(cancelled)return;dirty=true;
   if(running||timer||document.visibilityState!=="visible")return;
   timer=setTimeout(()=>{timer=undefined;void refresh();},Math.max(500,30000-(Date.now()-lastStarted),failures?Math.min(90000,3000*2**Math.min(failures,5)):0));
  };
  const refresh=async()=>{
   if(cancelled||running||document.visibilityState!=="visible")return;
   running=true;dirty=false;lastStarted=Date.now();
   try{const data=await loadContactActivity(key.split(","),controller.signal);if(!cancelled){setSnapshot({identity,data});failures=0;}}
   catch{failures++;/* retain the last successful snapshot */}
   finally{running=false;if(dirty&&!cancelled)schedule();}
  };
  schedule();
  const interval=setInterval(schedule,120000);
  window.addEventListener("wacrm-agenda-changed",schedule);
  window.addEventListener("focus",schedule);
  const changed=(event:Event)=>{const t=(event as CustomEvent).detail?.table;if(["*","conversation_row","private_activity","advisor_tasks","agenda_row","messages","conversations"].includes(t))schedule();};
  window.addEventListener("wacrm:cache-change",changed);
  return()=>{cancelled=true;controller.abort();if(timer)clearTimeout(timer);clearInterval(interval);window.removeEventListener("wacrm-agenda-changed",schedule);window.removeEventListener("focus",schedule);window.removeEventListener("wacrm:cache-change",changed);};
 },[key,identity,enabled]);
 return snapshot.identity===identity?snapshot.data:{};
}
export const mostRecent=(a:string|null|undefined,b:string|null|undefined)=>a&&b?(Date.parse(a)>=Date.parse(b)?a:b):a||b||null;
