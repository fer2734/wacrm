import {NextResponse} from "next/server";
import {getCurrentAccount,toErrorResponse} from "@/lib/auth/account";
import {privateWASecrets} from "@/lib/private-wa/secrets";
import {supabaseAdmin} from "@/lib/flows/admin-client";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store, max-age=0"};
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
const actions=["start","pair","logout","send","new-chat","media","archive","read","sync","clear-history","delete-inbox","set-bot"];
const fresh=(value:unknown)=>typeof value==="string"&&Number.isFinite(Date.parse(value))&&Date.now()-Date.parse(value)<=60000&&Date.now()-Date.parse(value)>=-5000;
// This is only called after the authenticated owner/account/inbox check below.
async function monitoredStatus(inboxId:string,phone:string|null){
 if(!phone)return {status:"unverified",source:"unavailable",requiresLink:false};
 try{
  const {data:h,error}=await supabaseAdmin().from("private_wa_health").select("state,last_seen_at,last_ok_at,diagnostic").eq("inbox_id",inboxId).abortSignal(AbortSignal.timeout(3500)).maybeSingle();
  if(error||!h)return {status:"unverified",source:"unavailable",requiresLink:false};
  const info={source:"monitor",phone,lastHealthAt:h.last_ok_at,diagnostic:h.diagnostic};
  if(h.state==="paused")return {...info,status:"paused",requiresLink:false};
  if(!fresh(h.last_seen_at))return {...info,status:"unverified",requiresLink:false};
  if(h.state==="connected"&&fresh(h.last_ok_at))return {...info,status:"connected",requiresLink:false};
  if(h.state==="requires_link")return {...info,status:"requires_link",requiresLink:true};
  if(h.state==="reconnecting")return {...info,status:"reconnecting",requiresLink:false};
  return {...info,status:"unverified",requiresLink:false};
 }catch{return {status:"unverified",source:"unavailable",requiresLink:false};}
}
async function proxy(action:string,body:Record<string,unknown>={}){
 const ctx=await getCurrentAccount();
 if(ctx.role!=="agent")return reply({error:"WhatsApp privado está disponible únicamente para asesores."},403);
 const inboxId=String(body.inboxId||"");
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(inboxId))return reply({error:"Seleccioná una bandeja privada."},400);
 const {data:inbox,error:ie}=await ctx.supabase.from("private_wa_inboxes").select("id,linked_number").eq("id",inboxId).eq("account_id",ctx.accountId).eq("user_id",ctx.userId).maybeSingle();
 if(ie||!inbox)return reply({error:"Bandeja no disponible."},403);
 if(action==="set-bot"){
  if(typeof body.enabled!=="boolean")return reply({error:"Indicá si el bot debe estar activo."},400);
  const {data,error}=await supabaseAdmin().rpc("valle_private_bot_toggle_v1",{p_account:ctx.accountId,p_user:ctx.userId,p_inbox:inboxId,p_enabled:body.enabled});
  if(error||!data||data.enabled!==body.enabled)return reply({error:"No se pudo guardar el estado del bot."},error?503:409);
  return reply({enabled:data.enabled});
 }
 if(action==="clear-history"||action==="delete-inbox"){
  if(body.confirmed!==true||body.expectedLinkedNumber!==inbox.linked_number)return reply({error:"Confirmá la bandeja y el historial que querés eliminar."},409);
  if(action==="delete-inbox"){
   if(inbox.linked_number!==null)return reply({error:"Solo se pueden eliminar bandejas sin número asociado."},409);
   const {gatewayUrl:host,gatewayToken:token}=privateWASecrets();
   if(!host||!token)return reply({error:"No se puede comprobar la sesión privada."},503);
   try{
    const url=new URL("/session/"+ctx.userId+"/"+inboxId+"/",host);
    const gatewayHeaders={Authorization:"Bearer "+token,"Content-Type":"application/json","X-Account-Id":ctx.accountId};
    const status=await fetch(new URL("status",url),{headers:gatewayHeaders,cache:"no-store",signal:AbortSignal.timeout(6500)});
    const state=await status.json();
    if(!status.ok||!state||state.phone||state.pairPhone||!["not_connected","disconnected","requires_link","error","paused"].includes(state.status))return reply({error:"La bandeja no está vacía o se está vinculando un número. Verificá su estado."},409);
    const closed=await fetch(new URL("logout",url),{method:"POST",headers:gatewayHeaders,body:JSON.stringify({accountId:ctx.accountId,userId:ctx.userId,inboxId}),signal:AbortSignal.timeout(30000),cache:"no-store"});
    const result=await closed.json();
    if(!closed.ok||result.status!=="disconnected")return reply({error:"No se confirmó el cierre de esta bandeja."},503);
   }catch{return reply({error:"No se pudo comprobar y cerrar la bandeja. No se eliminó."},503);}
  }else if(!inbox.linked_number)return reply({error:"Esta bandeja todavía no tiene historial vinculado."},409);
  const admin=supabaseAdmin();
  const {data,error}=await admin.rpc("valle_private_history_v1",{p_account:ctx.accountId,p_user:ctx.userId,p_inbox:inboxId,p_expected_number:inbox.linked_number,p_action:action});
  if(error||!data?.ok)return reply({error:"No se pudo eliminar. Verificá que la bandeja no haya cambiado."},error?503:409);
  // Only remove voice files actually referenced by the deleted private notes.
  const paths=Array.isArray(data.audio_paths)?data.audio_paths.filter((p:unknown):p is string=>typeof p==="string"&&p.startsWith(ctx.userId+"/")&&!p.includes("..")&&!p.includes("\\")):[];
  let warning:string|undefined;
  for(let i=0;i<paths.length;i+=100){
   try{const {error:storageError}=await admin.storage.from("private-wa-voice-notes").remove(paths.slice(i,i+100));if(storageError)warning="El historial se eliminó; quedaron archivos de voz pendientes de limpiar.";}catch{warning="El historial se eliminó; quedaron archivos de voz pendientes de limpiar.";}
  }
  return reply({ok:true,messages:data.messages,notes:data.notes,cutoff:data.cutoff,warning});
 }
 if(action==="pair"&&inbox.linked_number&&String(body.phone||"").replace(/\D/g,"")!==inbox.linked_number)return reply({error:"Esta bandeja pertenece a otro número. Agregá una bandeja nueva."},409);
 if(["send","new-chat","media","archive","read","sync"].includes(action)&&(!inbox.linked_number||body.linkedNumber!==inbox.linked_number))return reply({error:"Número no asociado a esta bandeja."},409);
 if(action==="media"){
  if(typeof body.chatId!=="string"||typeof body.messageId!=="string")return reply({error:"Mensaje no disponible."},404);
  const {data:message,error:mediaError}=await ctx.supabase.from("private_wa_messages").select("message_id").match({account_id:ctx.accountId,user_id:ctx.userId,linked_number:inbox.linked_number,chat_id:body.chatId,message_id:body.messageId}).maybeSingle();
  if(mediaError||!message)return reply({error:"Mensaje no disponible en el historial privado."},404);
 }
 const {gatewayUrl:host,gatewayToken:token}=privateWASecrets();
 if(!host||!token)return action==="status"?reply(await monitoredStatus(inboxId,inbox.linked_number)):reply({error:"Servicio privado no configurado."},503);
 if(action==="pair"&&!/^\d{10,15}$/.test(String(body.phone||"").replace(/\D/g,"")))return reply({error:"Ingresá el teléfono con código de país."},400);
 if(action==="new-chat"&&(!/^\d{10,15}$/.test(String(body.phone||""))||typeof body.text!=="string"||!body.text.trim()||body.text.length>20000))return reply({error:"Ingresá un número internacional y un mensaje válido."},400);
 if(action==="send"&&(!body.chatId||(!body.text&&!body.media)))return reply({error:"Mensaje vacío."},400);
 const url=new URL("/session/"+ctx.userId+"/"+inboxId+"/"+action,host);
 let response:Response;
 try{
  response=await fetch(url,{method:action==="status"?"GET":"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","X-Account-Id":ctx.accountId},...(action==="status"?{}:{body:JSON.stringify({...body,accountId:ctx.accountId,userId:ctx.userId,inboxId,expectedPhone:inbox.linked_number})}),signal:AbortSignal.timeout(action==="status"?6500:action==="media"||action==="send"||action==="new-chat"?60000:30000),cache:"no-store"});
 }catch{return action==="status"?reply(await monitoredStatus(inboxId,inbox.linked_number)):reply({error:"No se pudo conectar al servicio privado."},503);}
 if(action==="media"&&response.ok){
  const type=response.headers.get("content-type")||"application/octet-stream";
  const allowed=/^(image\/(jpeg|png|webp|gif)|audio\/[a-z0-9.+-]+|video\/(mp4|webm)|application\/pdf)(;|$)/i.test(type);
  return new Response(response.body,{headers:{...headers,"Content-Type":allowed?type:"application/octet-stream","X-Content-Type-Options":"nosniff","Content-Disposition":allowed?"inline":"attachment"}});
 }
 const data=await response.json().catch(()=>({error:"Respuesta inválida"}));
 if(action==="status"){
  if(!response.ok||!data?.status)return reply(await monitoredStatus(inboxId,inbox.linked_number));
  if(data.status==="connected"&&(!fresh(data.lastHealthAt)||(inbox.linked_number&&data.phone!==inbox.linked_number))){
   return reply({...data,status:"unverified",requiresLink:false,qr:null,code:null,source:"gateway"});
  }
  // A missing in-memory slot is not proof of a revoked WhatsApp authorization.
  if(inbox.linked_number&&["not_connected","disconnected"].includes(data.status)){
   const monitor=await monitoredStatus(inboxId,inbox.linked_number);
   if(monitor.status==="paused"||monitor.status==="requires_link")return reply(monitor);
   return reply({...monitor,status:monitor.status==="reconnecting"?"reconnecting":"unverified",requiresLink:false});
  }
  return reply({...data,source:"gateway"});
 }
 return reply(data,response.status);
}
export async function GET(req:Request){try{return await proxy("status",{inboxId:new URL(req.url).searchParams.get("inboxId")});}catch(e){return toErrorResponse(e);}}
export async function POST(req:Request){try{
 const raw=await req.text();if(raw.length>23_000_000)return reply({error:"Archivo demasiado grande"},413);
 const body=JSON.parse(raw) as Record<string,unknown>;const action=String(body.action);
 if(!actions.includes(action))return reply({error:"Acción inválida"},400);
 if(action==="set-bot"&&(req.headers.get("sec-fetch-site")==="cross-site"||!req.headers.get("content-type")?.startsWith("application/json")))return reply({error:"Solicitud inválida."},400);
 return await proxy(action,body);
}catch(e){return toErrorResponse(e);}}
