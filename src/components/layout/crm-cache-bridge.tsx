"use client";
import {useEffect} from "react";
import {useAuth} from "@/hooks/use-auth";
import {createClient} from "@/lib/supabase/client";
import {markSharedChange} from "@/lib/supabase/shared-list-cache";
import {clearNavigationCache,invalidateNavigationCache,setNavigationScope} from "@/lib/supabase/navigation-cache";
export type CRMChange={table:string;structural?:boolean;op?:string;rowId?:string;chatId?:string;linkedNumber?:string;messageId?:string;revoked?:boolean};
export const CRM_CHANGE="wacrm:cache-change";
export function CRMCacheBridge(){
 const {accountId,accountRole,user,refreshProfile}=useAuth();
 const uid=user?.id;
 useEffect(()=>{
  if(!accountId||!accountRole||!uid){setNavigationScope("",false);return;}
  const identity=accountId+":"+uid+":"+accountRole;
  const db=createClient();let disposed=false,connected=[false,false],ever=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const queued=new Map<string,CRMChange>();
  const flush=()=>{timer=undefined;for(const change of queued.values())window.dispatchEvent(new CustomEvent(CRM_CHANGE,{detail:change}));queued.clear();};
  const queue=(change:CRMChange)=>{const key=[change.table,change.linkedNumber??"",change.rowId??change.chatId??"",change.messageId??""].join(":");const old=queued.get(key);queued.set(key,{...change,structural:change.structural||old?.structural});if(!timer)timer=setTimeout(flush,300);};
  const change=(raw:unknown)=>{
   if(disposed||!raw||typeof raw!=="object")return;
   const c=raw as CRMChange;if(typeof c.table!=="string")return;
   markSharedChange(c);
   if(c.table==="profiles")void refreshProfile();
   invalidateNavigationCache(c.revoked||c.table==="profiles"?"*":c.table==="conversation_row"?"conversations":c.table==="agenda_row"?"advisor_tasks":c.table,
     {broadcast:true,chatId:c.chatId,linkedNumber:c.linkedNumber,structural:c.structural});
   if(c.table==="conversation_row"&&c.structural&&c.rowId){
     invalidateNavigationCache("messages",{conversationId:c.rowId,structural:true});
     invalidateNavigationCache("contact_stage_history");
     invalidateNavigationCache("private_wa_shared_history",{conversationId:c.rowId});
   }
   if(c.table==="private_wa_chats"&&c.op==="DELETE")invalidateNavigationCache("private_wa_messages",{chatId:c.chatId,linkedNumber:c.linkedNumber});
   queue(c);
  };
  const status=(i:number,state:string)=>{
   if(disposed)return;connected[i]=state==="SUBSCRIBED";
   const ready=connected.every(Boolean);
   setNavigationScope(identity,ready);
   if(ready){if(ever)queue({table:"*",structural:true});ever=true;}
   else if(state==="CHANNEL_ERROR"||state==="TIMED_OUT"||state==="CLOSED"){clearNavigationCache();}
  };
  const topics=["valle-cache-account:"+accountId,"valle-cache-user:"+accountId+":"+uid];
  const channels=topics.map((topic,i)=>db.channel(topic,{config:{private:true}})
    .on("broadcast",{event:"change"},event=>change(event.payload))
    .subscribe(state=>status(i,state)));
  const visibility=()=>{if(document.visibilityState!=="visible")clearNavigationCache();else{clearNavigationCache();queue({table:"*",structural:true});}};
  const offline=()=>{setNavigationScope(identity,false);};
  const online=()=>{clearNavigationCache();setNavigationScope(identity,connected.every(Boolean));queue({table:"*",structural:true});};
  document.addEventListener("visibilitychange",visibility);window.addEventListener("offline",offline);window.addEventListener("online",online);
  return()=>{disposed=true;if(timer)clearTimeout(timer);queued.clear();setNavigationScope("",false);document.removeEventListener("visibilitychange",visibility);window.removeEventListener("offline",offline);window.removeEventListener("online",online);for(const ch of channels)void db.removeChannel(ch);};
 },[accountId,accountRole,uid,refreshProfile]);
 return null;
}
