"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {useAuth} from "@/hooks/use-auth";
export function useInternalUnread(scope:string){
 const {accountId,user}=useAuth();
 const [counts,setCounts]=useState<Record<string,number>>({});
 useEffect(()=>{
  if(!accountId||!user?.id)return;
  const db=createClient();let live=true,seq=0;
  async function refresh(){const n=++seq;const {data,error}=await db.rpc("internal_chat_unread",{p_account:accountId});if(live&&n===seq&&!error)setCounts(Object.fromEntries((data??[]).map((r:{conversation_key:string;unread_count:number})=>[r.conversation_key,Number(r.unread_count)])));}
  const run=()=>void refresh();
  run();
  const ch=db.channel("internal-unread:"+scope+":"+accountId).on("postgres_changes",{event:"INSERT",schema:"public",table:"internal_chat_messages",filter:"account_id=eq."+accountId},run).subscribe();
  const timer=window.setInterval(run,5000);
  window.addEventListener("focus",run);window.addEventListener("internal-chat-read",run);
  return()=>{live=false;window.clearInterval(timer);window.removeEventListener("focus",run);window.removeEventListener("internal-chat-read",run);void db.removeChannel(ch);};
 },[accountId,user?.id,scope]);
 return accountId&&user?.id?counts:{};
}
