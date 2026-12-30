"use client";
import {createRequestGate,type Lane} from "./request-gate";
import {readTimeoutSignal} from "./read-timeout";
import {ThreadWindowCache} from "@/lib/inbox/thread-window";
import type {Message} from "@/types";
import {resetSharedLists,setSharedScope,markSharedMutation,markSharedChange} from "./shared-list-cache";

// Browser-session cache. Never persist customer payloads to disk or use
// this cache as a source of authorization. Only reuse successful RLS-checked
// reads while both private broadcast subscriptions are connected.
const reads:Record<string,string[]> = {
 conversations:["conversations","contacts","contact_tags","tags","conversation_archives"],
 contacts:["contacts","conversations"], deals:["deals","conversations","contacts","contact_stage_history"],
 advisor_tasks:["advisor_tasks","conversations"], conversation_archives:["conversation_archives","conversations"],
 private_wa_inboxes:["private_wa_inboxes","profiles"],
 private_wa_chats:["private_wa_chats","private_wa_inboxes","profiles"],
 private_wa_messages:["private_wa_messages","private_wa_inboxes","profiles"],
 private_wa_notes:["private_wa_notes","private_wa_inboxes","profiles"],
 messages:["messages"], contact_notes:["contact_notes","contacts"],
 contact_stage_history:["contact_stage_history"],
 profiles:["profiles"],
 private_wa_shared_history:["private_wa_shared_history","private_wa_inboxes","contact_stage_history"],
 pipeline_stages:["pipeline_stages","deals"],tags:["tags","contact_tags"],
 rpc_inbox_message_delta:["messages","conversations"],
 rpc_valle_contact_activity_v2:["messages","conversations","advisor_tasks","private_activity","deals"],
 rpc_private_wa_crm_stage_matches:["private_wa_chats","private_wa_inboxes","contacts","conversations","deals","contact_stage_history"],
 rpc_private_wa_crm_matches:["private_wa_chats","private_wa_inboxes","contacts","conversations","deals","contact_notes","contact_stage_history","advisor_tasks"],
 rpc_sales_followup_list_v2:["contacts","conversations","deals","contact_notes","contact_stage_history","advisor_tasks","contact_aliases","private_activity","messages"],
 rpc_valle_admin_chat_metrics_v3:["conversations","contacts","deals","messages","private_activity","advisor_tasks","contact_notes","contact_stage_history","conversation_archives"],
 rpc_valle_sales_dashboard:["conversations","deals","advisor_tasks","contact_stage_history"],
 rpc_crm_visible_contact_aliases:["contact_aliases","conversations","contacts"],
 rpc_valle_months:["valle_sales_events","conversations","private_wa_chats","private_wa_inboxes","profiles"],
 rpc_get_conversation_intake_summary:["flow_runs","conversations"],
 rpc_valle_call_history:["deals"],
};
// Read-only RPCs must never clear the cache or consume the reserved write lane.
const nonMutatingRpc=new Set(["valle_call_history","filter_contacts_by_tags","valle_matrix","valle_private_first","valle_agenda_target","search_conversation_bot_summary","internal_chat_unread","can_transfer_own_crm","valle_supervisor_chat_detail","private_wa_chat_cache_versions","private_wa_message_cache_versions","inbox_list_delta","touch_presence","claim_my_agenda_notifications"]);
// These small RPCs have verified, bounded write sets. Unknown RPCs retain
// the conservative full-invalidation behavior.
type MutationScope={tables:string[];privateChat?:{linkedNumber:string;chatId:string}};
function salesEventArgs(resource:string,body:BodyInit|null|undefined):{p_action?:string;p_key?:string}|null{
 if(resource!=="rpc_valle_sales_event"||typeof body!=="string")return null;
 try{const args=JSON.parse(body);return args&&typeof args==="object"&&!Array.isArray(args)?args:null;}catch{return null;}
}
function mutationScope(resource:string,event:ReturnType<typeof salesEventArgs>):MutationScope|null{
 if(resource==="rpc_set_conversation_stage")return {tables:["deals","contact_stage_history"]};
 if(resource!=="rpc_valle_sales_event"||!event)return null;
 if(event.p_action==="month")return {tables:["valle_sales_events"]};
 if(event.p_action==="attempt"&&typeof event.p_key==="string"){
  if(event.p_key.startsWith("c:"))return {tables:["deals","valle_sales_events"]};
  const match=/^p:(\d+):(.+)$/.exec(event.p_key);
  if(match)return {tables:["private_wa_chats","valle_sales_events"],privateChat:{linkedNumber:match[1],chatId:match[2]}};
 }
 return null;
}
type ReadTarget={conversationId?:string;chatId?:string;linkedNumber?:string;broadcast?:boolean;structural?:boolean};
type Saved={url:string;body:ArrayBuffer;status:number;statusText:string;headers:[string,string][];expires:number;resource:string};
type Pending={promise:Promise<Saved>;resource:string;url:string;invalidated?:boolean};
const gate=createRequestGate();
const entries=new Map<string,Saved>();
const threadWindows=new ThreadWindowCache();
const pending=new Map<string,Pending>();
let scope="",live=false,epoch=0,inboxRealtime=false;
const revisions=new Map<string,number>();
const tableVersions=new Map<string,number>();
const MAX_ENTRIES=160,MAX_BYTES=16*1024*1024,MAX_ITEM=2*1024*1024,TTL=120_000,HISTORY_TTL=300_000;
let byteCount=0;
function remove(key:string){const old=entries.get(key);if(old){byteCount-=old.body.byteLength;entries.delete(key);}}
export function clearNavigationCache(){threadWindows.clear();epoch++;entries.clear();pending.clear();revisions.clear();tableVersions.clear();byteCount=0;resetSharedLists();}
export function setNavigationScope(identity:string,connected:boolean){
 if(scope!==identity||live!==connected){clearNavigationCache();scope=identity;live=connected;}setSharedScope(identity,connected);
}
export function navigationLive(){return live;}
export function inboxThreadStamp(){return inboxRealtime?navigationResourceStamp([]):null;}
export function getInboxThread(id:string){return threadWindows.get(id,inboxThreadStamp());}
export function inboxThreadRevision(id:string){return threadWindows.version(id);}
export function saveInboxThread(id:string,stamp:string|null,revision:string,messages:Message[],versions:Record<string,string>){if(stamp===inboxThreadStamp())threadWindows.save(id,stamp,revision,messages,versions);}
export function removeInboxThreadMessage(id:string,messageId:string){threadWindows.removeMessage(id,messageId);}
// Rehydrate only exact, still-authorized private chat responses from the
// existing browser memory cache. No new persistence or permission bypass.
export function peekPrivateChatRead<T>(resource:"private_wa_messages"|"private_wa_notes"|"rpc_private_wa_crm_matches", accountId:string,userId:string,linked:string,chatId:string,inboxId:string):T|undefined{
 if(!navigationResourceStamp([])||!scope.startsWith(accountId+":"+userId+":"))return;
 for(const [key,item] of entries){
  if(item.resource!==resource||item.expires<=Date.now())continue;
  const p=new URL(item.url).searchParams;
  if(resource==="rpc_private_wa_crm_matches"){
   try{const [identity,method,,,body]=JSON.parse(key);const args=JSON.parse(body);if(identity!==scope||method!=="POST"||args.p_inbox!==inboxId||args.p_chat!==chatId)continue;}catch{continue;}
  }else{
   if(p.get("account_id")!=="eq."+accountId||p.get("user_id")!=="eq."+userId||p.get("linked_number")!=="eq."+linked||p.get("chat_id")!=="eq."+chatId)continue;
   if(resource==="private_wa_messages"){
    if(p.get("select")!=="message_id,body,kind,from_me,has_media,sent_at"||p.get("limit")!=="60"||p.has("message_id"))continue;
   }else if(p.get("select")!=="id,body,audio_path,created_at"||p.has("id")||p.has("limit")||p.has("offset"))continue;
  }
  try{return JSON.parse(new TextDecoder().decode(item.body)) as T;}catch{return;}
 }
}
// Only reuse chat windows while the authorization broadcasts AND the inbox's
// actual per-message realtime subscription are live. No customer data on disk.
export function setInboxMessageRealtime(ready:boolean){
 if(inboxRealtime===ready)return;
 inboxRealtime=ready;
 invalidateNavigationCache("messages");
}
export function navigationResourceStamp(tables:string[]):string|null{
 if(!scope||!live||typeof document==="undefined"||document.visibilityState!=="visible")return null;
 return JSON.stringify([scope,epoch,tables.map(t=>tableVersions.get(t)??0)]);
}
function matchesTarget(url:string,target:ReadTarget){
 const params=new URL(url).searchParams;
 const matches=(name:string,value?:string)=>!value||!params.has(name)||params.get(name)==="eq."+value;
 return matches("conversation_id",target.conversationId)&&matches("chat_id",target.chatId)&&matches("linked_number",target.linkedNumber);
}
export function invalidateNavigationCache(table:string,target:ReadTarget={}){
 if(table==="profiles"||table==="*"){clearNavigationCache();return;}
 if(table==="conversations"&&target.structural)tableVersions.set("conversation_access",(tableVersions.get("conversation_access")??0)+1);
 if(table==="messages"&&!(target.broadcast&&inboxRealtime&&!target.structural))threadWindows.invalidate(target.conversationId,!!target.structural);
 tableVersions.set(table,(tableVersions.get(table)??0)+1);
 const affected=(resource:string,url?:string)=>{
  if(!reads[resource]?.includes(table))return false;
  // The general account broadcast does not carry a conversation ID.
  // The authorized inbox subscription invalidates its exact conversation
  // instead; broad invalidation remains the safe fallback when disconnected.
  if(resource==="messages"&&table==="messages"&&target.broadcast&&inboxRealtime&&!target.structural)return false;
  if(url&&((resource==="messages"&&table==="messages")||(resource==="private_wa_messages"&&table==="private_wa_messages")||(resource==="private_wa_notes"&&table==="private_wa_notes")||(resource==="private_wa_shared_history"&&table==="private_wa_shared_history")))return matchesTarget(url,target);
  return true;
 };
 for(const resource of Object.keys(reads))if(affected(resource))revisions.set(resource,(revisions.get(resource)??0)+1);
 for(const [key,value] of entries)if(affected(value.resource,value.url))remove(key);
 for(const [key,value] of pending)if(affected(value.resource,value.url)){value.invalidated=true;pending.delete(key);}
}
function response(v:Saved){return new Response(v.status===204||v.status===205||v.status===304?null:v.body.slice(0),{status:v.status,statusText:v.statusText,headers:v.headers});}
function cancelled(signal?:AbortSignal|null){if(signal?.aborted)throw signal.reason??new DOMException("Aborted","AbortError");}
function add(key:string,value:Saved){remove(key);entries.set(key,value);byteCount+=value.body.byteLength;while(entries.size>MAX_ENTRIES||byteCount>MAX_BYTES){const first=entries.keys().next().value;if(first===undefined)break;remove(first);}}
export async function navigationFetch(input:RequestInfo|URL,init?:RequestInit):Promise<Response>{
 return fetchNavigation(input,init,false);
}
async function fetchNavigation(input:RequestInfo|URL,init:RequestInit|undefined,retried:boolean):Promise<Response>{
 const raw=typeof input==="string"?input:input instanceof URL?input.href:null;
 if(typeof window==="undefined"||!raw)return fetch(input,init);
 const url=new URL(raw,window.location.origin),base=process.env.NEXT_PUBLIC_SUPABASE_URL;
 if(!base||url.origin!==new URL(base).origin||!url.pathname.startsWith("/rest/v1/"))return fetch(input,init);
 const method=(init?.method??"GET").toUpperCase(),path=url.pathname.slice("/rest/v1/".length);
 const rpc=path.startsWith("rpc/"),resource=rpc?"rpc_"+path.slice(4):path;
 const event=salesEventArgs(resource,init?.body);
 const readOnlyRpc=rpc&&(!!reads[resource]||nonMutatingRpc.has(path.slice(4))||event?.p_action==="history");
 const reading=method==="GET"||method==="HEAD"||readOnlyRpc;
 const background=["rpc_touch_presence","rpc_claim_my_agenda_notifications","rpc_internal_chat_unread","rpc_valle_contact_activity_v2"].includes(resource);
 const foreground=reading&&["messages","private_wa_messages","rpc_inbox_message_delta","conversations","private_wa_chats","conversation_archives"].includes(resource);
 const lane:Lane=background?"background":foreground?"foreground":reading?"interactive":"write";
 const send=(options?:RequestInit)=>gate.run(lane,()=>fetch(input,reading?{...options,signal:readTimeoutSignal(20000,options?.signal)}:options),options?.signal??undefined);

 // Reuse only scoped windows while their realtime invalidation is reliable.
 // Explicit refresh/reconnect, changes, and a bounded TTL revalidate them.
 // These RPCs share simultaneous reads only. Do not persist summaries or
 // months, because not every underlying table sends a realtime invalidation.
 const scopedGeneral=resource==="messages"&&url.searchParams.has("conversation_id");
 const scopedPrivate=resource==="private_wa_messages"&&url.searchParams.has("chat_id")&&url.searchParams.has("linked_number");
 const sharedHistoryPresence=resource==="private_wa_shared_history"&&url.searchParams.get("select")==="id";
 const scopedProfiles=resource==="profiles"&&url.searchParams.get("select")==="user_id,full_name,account_role"&&url.searchParams.has("account_id");
 const freshRead=["rpc_inbox_message_delta","rpc_get_conversation_intake_summary","rpc_valle_months"].includes(resource)
  ||(resource==="messages"&&(!scopedGeneral||!inboxRealtime))
  ||(resource==="private_wa_messages"&&!scopedPrivate)
  ||(resource==="private_wa_shared_history"&&!sharedHistoryPresence)
  ||(resource==="profiles"&&!scopedProfiles);
 const detailRead=method==="GET"&&(resource==="private_wa_notes"||resource==="contact_notes"||((resource==="deals"||resource==="conversation_archives")&&url.searchParams.has("conversation_id")));
 // Keep direct list fetches cancellable. Activity reads instead use the
 // session-scoped, permission-checked single-flight cache below: concurrent
 // views can share one RPC while an unmounted caller discards its result.
 if(init?.signal&&method==="GET"&&["conversations","conversation_archives"].includes(resource))return send({...init,cache:"no-store"});
 const allowed=!!reads[resource]&&(method==="GET"||(method==="POST"&&rpc&&typeof init?.body==="string"));
 if(!allowed){
  const mutates=method!=="GET"&&method!=="HEAD"&&!readOnlyRpc;
  // An exact primary-key mutation only dirties that row. The shared-list
  // delta loader rechecks it under RLS instead of reloading the entire list.
  // Never use this shortcut for an RPC, insert, broad filter or unknown ID.
  const idFilter=url.searchParams.getAll("id");
  const rowId=(method==="PATCH"||method==="DELETE")&&!rpc&&idFilter.length===1&&/^eq\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idFilter[0])?idFilter[0].slice(3):null;
  const rowTable=path==="conversations"?"conversation_row":path==="advisor_tasks"?"agenda_row":null;
  const bounded=rpc?mutationScope(resource,event):null;
  const mark=()=>{
   if(bounded){
    for(const table of bounded.tables){
     if(table==="private_wa_chats"&&bounded.privateChat)markSharedChange({table,...bounded.privateChat});
     else markSharedMutation(table);
     invalidateNavigationCache(table);
    }
   }else{
    if(rowId&&rowTable)markSharedChange({table:rowTable,rowId});else markSharedMutation(rpc?"*":path);
    invalidateNavigationCache(rpc?"*":path);
   }
  };
  if(mutates)mark();
  const result=await send(init);
  if(mutates&&result.ok)mark();
  return result;
 }
 if(!scope||!live||document.visibilityState!=="visible")return send(init);
 const headers=new Headers(init?.headers);
 // The exact bearer is part of the cache key; a token refresh cannot
 // accidentally reuse the former session's responses.
 if(!headers.get("authorization"))return send(init);
 const key=JSON.stringify([scope,method,url.href,Array.from(headers.entries()).sort(),init?.body??""]);
 cancelled(init?.signal);
 const hit=entries.get(key);
 if(!freshRead&&hit&&hit.expires>Date.now()){entries.delete(key);entries.set(key,hit);return response(hit);}
 if(hit)remove(key);
 let work=pending.get(key);
 if(!work){
  const generation=epoch,identity=scope,revision=revisions.get(resource)??0;
  const promise=(async()=>{
   // Independent request lifecycle: unmounting one screen must not abort
   // the same read still needed by another screen. No unlimited network wait.
   const rawResponse=await gate.run(lane,()=>fetch(input,{...init,cache:"no-store",signal:readTimeoutSignal(20000)}));
   const body=await rawResponse.arrayBuffer();
   const value:Saved={url:url.href,body,status:rawResponse.status,statusText:rawResponse.statusText,headers:Array.from(rawResponse.headers.entries()),expires:Date.now()+(resource==="contact_stage_history"||resource==="rpc_valle_call_history"||scopedGeneral||scopedPrivate?HISTORY_TTL:resource==="private_wa_notes"?TTL:detailRead?15000:TTL),resource};
   if(!freshRead&&rawResponse.ok&&body.byteLength<=MAX_ITEM&&scope===identity&&live&&generation===epoch&&revision===(revisions.get(resource)??0))add(key,value);
   return value;
  })();
  work={resource,promise,url:url.href};pending.set(key,work);
  const item=work;void promise.finally(()=>{if(pending.get(key)===item)pending.delete(key);}).catch(()=>{});
 }
 const requestScope=scope,requestEpoch=epoch;
 const result=await waitForRead(work.promise,init?.signal);
 cancelled(init?.signal);
 if(scope!==requestScope)throw new DOMException("Session or permissions changed","AbortError");
 if(requestEpoch!==epoch||work.invalidated){
  // A reconnect or invalidation can discard a successful request. Re-read
  // under the same exact account/user/role, never reuse its old response.
  if(!retried)return fetchNavigation(input,init,true);
  throw new DOMException("Session or permissions changed","AbortError");
 }
 return response(result);
}

function waitForRead<T>(promise:Promise<T>,signal?:AbortSignal|null):Promise<T>{
 if(!signal)return promise;
 if(signal.aborted)return Promise.reject(signal.reason);
 return new Promise<T>((resolve,reject)=>{
  const abort=()=>reject(signal.reason??new DOMException("Aborted","AbortError"));
  signal.addEventListener("abort",abort,{once:true});
  void promise.then(resolve,reject).finally(()=>signal.removeEventListener("abort",abort));
 });
}
