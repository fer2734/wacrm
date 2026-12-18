"use client";
import {useCallback} from "react";
import {createClient} from "@/lib/supabase/client";
import {useAuth} from "@/hooks/use-auth";
import {useSharedResource} from "./use-shared-resource";
const EMPTY:Record<string,number>={};
export function useInternalUnread(_scope:string){
 const {accountId,user,accountRole}=useAuth();
 const key=accountId&&user?.id&&accountRole?JSON.stringify(["internal-unread",accountId,user.id,accountRole]):"";
 const load=useCallback(async(signal:AbortSignal)=>{
  const {data,error}=await createClient().rpc("internal_chat_unread",{p_account:accountId}).abortSignal(signal);
  if(error)throw error;return Object.fromEntries((data??[]).map((r:{conversation_key:string;unread_count:number})=>[r.conversation_key,Number(r.unread_count)]));
 },[accountId]);
 const attach=useCallback((refresh:()=>void)=>{
  const db=createClient(),ch=db.channel("internal-unread:shared:"+accountId).on("postgres_changes",{event:"INSERT",schema:"public",table:"internal_chat_messages",filter:"account_id=eq."+accountId},refresh).subscribe();
  return()=>{void db.removeChannel(ch);};
 },[accountId]);
 return useSharedResource({key,load,attach,events:["focus","internal-chat-read"],interval:90000}).data??EMPTY;
}
