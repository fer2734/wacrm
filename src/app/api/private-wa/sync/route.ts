import {createHmac,timingSafeEqual} from "node:crypto";
import {NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/flows/admin-client";
import {privateWASecrets} from "@/lib/private-wa/secrets";
import {PRIVATE_INTERNAL_KINDS_FILTER,isPrivateInternalEvent} from "@/lib/private-wa/internal-events";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
const uuid=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const str=(x:unknown,n=1000)=>typeof x==="string"?x.slice(0,n):"";
const chatId=(x:unknown)=>typeof x==="string"&&/^[0-9-]+@(c\.us|lid|g\.us)$/.test(x)&&x.length<100;
const date=(x:unknown)=>typeof x==="string"&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
export async function POST(req:Request){
 const secret=privateWASecrets().callbackSecret;
 if(secret.length<32)return reply({error:"Not configured"},503);
 const raw=await req.text();if(raw.length>2_000_000)return reply({error:"Too large"},413);
 const a=Buffer.from(req.headers.get("x-valle-signature")||""),b=Buffer.from(createHmac("sha256",secret).update(raw).digest("hex"));
 if(a.length!==b.length||!timingSafeEqual(a,b))return reply({error:"Unauthorized"},401);
 try {
 const v=JSON.parse(raw);
 if(!uuid(v.accountId)||!uuid(v.userId)||!uuid(v.inboxId)||!/^\d{8,18}$/.test(v.linkedNumber||""))return reply({error:"Invalid identity"},400);
 const db=supabaseAdmin(),scope={account_id:v.accountId,user_id:v.userId,linked_number:v.linkedNumber};
 const {data:profile,error:pe}=await db.from("profiles").select("account_id").eq("user_id",v.userId).maybeSingle();
 if(pe||profile?.account_id!==v.accountId)return reply({error:"Forbidden"},403);
 const {data:inbox,error:ie}=await db.from("private_wa_inboxes").select("linked_number").eq("id",v.inboxId).eq("account_id",v.accountId).eq("user_id",v.userId).maybeSingle();
 if(ie||!inbox)return reply({error:"Unknown inbox"},403);
 if(v.action==="connected"){
  if(inbox.linked_number&&inbox.linked_number!==v.linkedNumber)return reply({error:"Wrong number for inbox"},409);
  if(inbox.linked_number===v.linkedNumber)return reply({ok:true});
  const {data:bound,error}=await db.from("private_wa_inboxes").update({linked_number:v.linkedNumber}).eq("id",v.inboxId).eq("account_id",v.accountId).eq("user_id",v.userId).or("linked_number.is.null,linked_number.eq."+v.linkedNumber).select("id").maybeSingle();
  return error||!bound?reply({error:"Number already linked or different number"},409):reply({ok:true});
 }
 if(inbox.linked_number!==v.linkedNumber)return reply({error:"Wrong number"},403);
 if(v.action==="health"){
  if(!["connected","reconnecting","requires_link","paused"].includes(v.state))return reply({error:"Invalid health state"},400);
  const {error}=await db.rpc("private_wa_heartbeat",{p_inbox:v.inboxId,p_state:v.state,p_sync:date(v.lastSyncAt),p_bot:date(v.lastBotTickAt),p_diagnostic:str(v.diagnostic,80)||null});
  return error?reply({error:"Health write failed"},500):reply({ok:true});
 }
 if(v.action==="cursors"){
  const {data,error}=await db.from("private_wa_chats").select("chat_id,sync_cursor,sync_cursor_at").match(scope).order("chat_id").range(Math.max(0,Number(v.offset)||0),Math.max(0,Number(v.offset)||0)+499);
  return error?reply({error:"Database unavailable"},500):reply({rows:data});
 }
 if(v.action==="bot-list"){
  const {data,error}=await db.from("private_wa_chats").select("chat_id,bot_state,bot_revision,archived").match(scope).eq("bot_state->>status","active").limit(1000);
  return error?reply({error:"Bot list failed"},500):reply({rows:data});
 }
 if(v.action==="bot-context"||v.action==="bot-save"){
  if(!chatId(v.chatId)||String(v.chatId).endsWith("@g.us"))return reply({error:"Invalid bot chat"},400);
  const key={...scope,chat_id:v.chatId};
  const {data:row,error:re}=await db.from("private_wa_chats").select("bot_state,bot_revision,archived,phone").match(key).maybeSingle();
  if(re)return reply({error:"Bot lookup failed"},500);
  if(!row)return v.action==="bot-context"?reply({state:null,revision:0,previous:true}):reply({saved:false});
  if(v.action==="bot-context"){
   const current={state:row.bot_state,revision:row.bot_revision,archived:row.archived};
   if(row.bot_state||row.archived||!str(v.messageId,250))return reply(current);
   const excludedKinds=PRIVATE_INTERNAL_KINDS_FILTER;
   const {data:incoming,error:ie}=await db.from("private_wa_messages").select("sent_at").match(key).eq("message_id",v.messageId).maybeSingle();
   if(ie||!incoming)return reply({error:"Incoming message lookup failed"},500);
   const {data:old,error:oe}=await db.from("private_wa_messages").select("message_id").match(key).neq("message_id",v.messageId).not("kind","in",excludedKinds).or("from_me.eq.true,sent_at.lt."+incoming.sent_at).limit(1);
   if(oe)return reply({error:"History lookup failed"},500);
   if(old?.length)return reply({...current,previous:true});
   // Existing general CRM contacts are not imported or reassigned; suppress a duplicate questionnaire.
   const phone=String(row.phone||"");
   if(phone){
    const variants=[phone,"+"+phone];
    if(/^549\d{10}$/.test(phone))variants.push(phone.replace(/^549/,"54"),"+"+phone.replace(/^549/,"54"));
    if(/^54\d{10}$/.test(phone))variants.push(phone.replace(/^54/,"549"),"+"+phone.replace(/^54/,"549"));
    const {data:known,error:ke}=await db.from("contacts").select("id").eq("account_id",v.accountId).in("phone",variants).limit(1);
    if(ke)return reply({error:"Existing contact check failed"},500);
    if(known?.length)return reply({...current,previous:true});
   }
   const {data:flows,error:fe}=await db.from("flows").select("id,entry_node_id,trigger_config").eq("account_id",v.accountId).eq("status","active").eq("trigger_type","first_inbound_message").eq("trigger_config->>sales_intake","true").order("created_at",{ascending:true}).limit(1);
   if(fe)return reply({error:"Flow lookup failed"},500);
   const flow=flows?.[0];if(!flow)return reply(current);
   const {data:nodes,error:ne}=await db.from("flow_nodes").select("node_key,node_type,config").eq("flow_id",flow.id);
   if(ne)return reply({error:"Flow nodes lookup failed"},500);
   return reply({...current,flow:{id:flow.id,entry_node_id:flow.entry_node_id,nodes}});
  }
  const state=v.state;
  if(!Number.isInteger(v.revision)||v.revision<0||!state||typeof state!=="object"||Array.isArray(state)||!["active","completed","timeout","manual","error"].includes(state.status)||JSON.stringify(state).length>100000)return reply({error:"Invalid bot state"},400);
  if(row.archived&&state.status==="active")return reply({saved:false});
  if(row.bot_state&&row.bot_state.status!=="active"&&row.bot_state.status!==state.status)return reply({saved:false});
  const {data:updated,error:ue}=await db.from("private_wa_chats").update({bot_state:state,bot_revision:v.revision+1}).match(key).eq("bot_revision",v.revision).select("bot_revision").maybeSingle();
  if(ue)return reply({error:"Bot save failed"},500);
  if(!updated)return reply({saved:false});
  if((state.status==="completed"||state.status==="timeout"||state.status==="error")&&row.bot_state?.status==="active"){
   const title=state.status==="completed"?"Cliente precalificado en tu WhatsApp privado":"Cliente privado pendiente de atención";
   const body=[str(state.vars?.nombre,100)||row.phone||"Nuevo cliente",str(state.vars?.tipo_vehiculo,100),str(state.vars?.marca,100),str(state.vars?.modelo,100),state.vars?.cuota?"Cuota: "+str(state.vars.cuota,100):""].filter(Boolean).join(" · ");
   const {error:notice}=await db.from("notifications").insert({account_id:v.accountId,user_id:v.userId,type:"private_lead",title,body});
   if(notice)console.error("[private-wa-bot] Notification failed",notice.code);
  }
  return reply({saved:true,revision:updated.bot_revision});
 }
 if(v.action!=="batch"||!chatId(v.chat?.chat_id)||!Array.isArray(v.messages)||v.messages.length>100)return reply({error:"Invalid batch"},400);
 const c=v.chat;const key={...scope,chat_id:c.chat_id};
 // Ensure the chat exists without replacing local aliases, stages or notes.
 const patch:Record<string,unknown>={...key};
 if(typeof c.name==="string")patch.name=str(c.name,200);
 if(typeof c.phone==="string"&&/^\d{8,18}$/.test(c.phone))patch.phone=c.phone;
 if(typeof c.archived==="boolean")patch.archived=c.archived;
 if(Number.isInteger(c.unread_count))patch.unread_count=Math.max(0,c.unread_count);
 if(Array.isArray(c.labels))patch.labels=c.labels.slice(0,100).map((l:Record<string,unknown>)=>({id:str(l.id,80),name:str(l.name,120),color:/^#[0-9a-f]{6}$/i.test(String(l.color))?l.color:null}));
 // Null also means the WhatsApp Business feature is unavailable; retain the last confirmed note.
 if(typeof c.wa_note==="string"&&c.wa_note.trim()){
  patch.wa_note=str(c.wa_note,10000);
  if(typeof c.wa_note_id==="string")patch.wa_note_id=str(c.wa_note_id,250)||null;
  if("wa_note_created_at" in c)patch.wa_note_created_at=date(c.wa_note_created_at);
  if("wa_note_modified_at" in c)patch.wa_note_modified_at=date(c.wa_note_modified_at);
 }
 const {data:existing,error:lookup}=await db.from("private_wa_chats").select("name,phone,archived,unread_count,labels,wa_note,wa_note_id,wa_note_created_at,wa_note_modified_at,last_message,last_message_at,sync_cursor,sync_cursor_at").match(key).maybeSingle();
 if(lookup)return reply({error:"Chat lookup failed"},500);
 if(!existing){
  const {error}=await db.from("private_wa_chats").upsert(patch,{onConflict:"account_id,user_id,linked_number,chat_id",ignoreDuplicates:true});
  if(error)return reply({error:"Chat write failed"},500);
 }else{
  const current=existing as Record<string,unknown>;
  const changed=Object.fromEntries(Object.entries(patch).filter(([k,val])=>!(k in key)&&JSON.stringify(current[k])!==JSON.stringify(val)));
  if(Object.keys(changed).length){const {error}=await db.from("private_wa_chats").update(changed).match(key);if(error)return reply({error:"Chat write failed"},500);}
 }
 const validRows=v.messages.filter((m:Record<string,unknown>)=>str(m.message_id,250)&&date(m.sent_at)).map((m:Record<string,unknown>)=>({...key,message_id:str(m.message_id,250),from_me:m.from_me===true,body:str(m.body,20000),kind:str(m.kind,40)||"chat",has_media:m.has_media===true,sent_at:date(m.sent_at)}));
 if(validRows.length!==v.messages.length)return reply({error:"Invalid messages"},400);
 const rows=validRows.filter((m:{kind:string})=>!isPrivateInternalEvent(m.kind));
 if(rows.length){const {error}=await db.from("private_wa_messages").upsert(rows,{onConflict:"account_id,user_id,linked_number,chat_id,message_id",ignoreDuplicates:true});if(error)return reply({error:"Message write failed"},500);}
 const {data:latest,error:le}=await db.from("private_wa_messages").select("body,kind,sent_at").match(key).not("kind","in",PRIVATE_INTERNAL_KINDS_FILTER).order("sent_at",{ascending:false}).order("message_id",{ascending:false}).limit(1).maybeSingle();
 if(le)return reply({error:"Message lookup failed"},500);
 if(latest&&(!existing||date(existing.last_message_at)!==date(latest.sent_at)||existing.last_message!==(latest.body||latest.kind))){const {error}=await db.from("private_wa_chats").update({last_message:latest.body||latest.kind,last_message_at:latest.sent_at}).match(key).or("last_message_at.is.null,last_message_at.lte."+latest.sent_at);if(error)return reply({error:"Chat timestamp failed"},500);}
 if(v.cursor&&str(v.cursor.id,250)&&date(v.cursor.at)&&(!existing||existing.sync_cursor!==str(v.cursor.id,250)||date(existing.sync_cursor_at)!==date(v.cursor.at))){
  const {error}=await db.from("private_wa_chats").update({sync_cursor:str(v.cursor.id,250),sync_cursor_at:date(v.cursor.at)}).match(key).or("sync_cursor_at.is.null,sync_cursor_at.lte."+date(v.cursor.at));if(error)return reply({error:"Cursor write failed"},500);
 }
 return reply({ok:true});
 }catch{return reply({error:"Sync failed"},500);}
}
