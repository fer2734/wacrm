"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
export type ContactActivity={conversation_id:string;last_sent_at:string|null;source:"general"|"private"|null;next_followup_at:string|null;last_message_at?:string|null};
export async function loadContactActivity(ids:string[],signal?:AbortSignal):Promise<Record<string,ContactActivity>>{
 const unique=[...new Set(ids.filter(Boolean))];const result:Record<string,ContactActivity>={};const db=createClient();
 for(let i=0;i<unique.length;i+=200){const query=db.rpc("valle_contact_activity_v2",{p_conversations:unique.slice(i,i+200)});const {data,error}=await (signal?query.abortSignal(signal):query);if(error)throw error;for(const row of (data||[]) as ContactActivity[])result[row.conversation_id]=row;}
 return result;
}
export function useContactActivity(ids:string[],identity:string){
 const key=[...new Set(ids.filter(Boolean))].sort().join(",");
 const [snapshot,setSnapshot]=useState<{identity:string;data:Record<string,ContactActivity>}>({identity:"",data:{}});
 useEffect(()=>{let cancelled=false,running=false;const controller=new AbortController();const refresh=async()=>{if(running||document.visibilityState!=="visible")return;running=true;try{const data=await loadContactActivity(key?key.split(","):[],controller.signal);if(!cancelled)setSnapshot({identity,data});}catch{}finally{running=false;}};
 if(identity){void refresh();}const timer=setInterval(()=>void refresh(),60000);window.addEventListener("wacrm-agenda-changed",refresh);window.addEventListener("focus",refresh);const changed=(event:Event)=>{const t=(event as CustomEvent).detail?.table;if(["*","messages","conversations","private_activity","advisor_tasks"].includes(t))void refresh();};window.addEventListener("wacrm:cache-change",changed);
 return()=>{cancelled=true;controller.abort();clearInterval(timer);window.removeEventListener("wacrm-agenda-changed",refresh);window.removeEventListener("focus",refresh);window.removeEventListener("wacrm:cache-change",changed);};
 },[key,identity]);
 return snapshot.identity===identity?snapshot.data:{};
}
export const mostRecent=(a:string|null|undefined,b:string|null|undefined)=>a&&b?(Date.parse(a)>=Date.parse(b)?a:b):a||b||null;
