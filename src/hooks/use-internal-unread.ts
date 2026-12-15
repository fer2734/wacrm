"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {useAuth} from "@/hooks/use-auth";
export function useInternalUnread(scope:string){
 const {accountId,user}=useAuth();
 const [counts,setCounts]=useState<Record<string,number>>({});
 useEffect(()=>{
  if(!accountId||!user?.id)return;
  const db=createClient();let live=true,busy=false,pending=false;
  const controller=new AbortController();
  async function refresh(){if(!live)return;if(busy){pending=true;return;}busy=true;try{const {data,error}=await db.rpc("internal_chat_unread",{p_account:accountId}).abortSignal(controller.signal);if(live&&!error)setCounts(Object.fromEntries((data??[]).map((r:{conversation_key:string;unread_count:number})=>[r.conversation_key,Number(r.unread_count)])));}finally{busy=false;if(live&&pending){pending=false;void refresh();}}}
  const run=()=>void refresh();
  run();
  const ch=db.channel("internal-unread:"+scope+":"+accountId).on("postgres_changes",{event:"INSERT",schema:"public",table:"internal_chat_messages",filter:"account_id=eq."+accountId},run).subscribe();
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible'&&!busy)run();},30000);
  window.addEventListener("focus",run);window.addEventListener("internal-chat-read",run);
  return()=>{live=false;controller.abort();window.clearInterval(timer);window.removeEventListener("focus",run);window.removeEventListener("internal-chat-read",run);void db.removeChannel(ch);};
 },[accountId,user?.id,scope]);
 return accountId&&user?.id?counts:{};
}
