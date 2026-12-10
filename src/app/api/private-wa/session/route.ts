import {NextResponse} from "next/server";
import {getCurrentAccount,toErrorResponse} from "@/lib/auth/account";
import {privateWASecrets} from "@/lib/private-wa/secrets";
import {supabaseAdmin} from "@/lib/flows/admin-client";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store, max-age=0"};
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
const actions=["start","pair","logout","send","new-chat","media","archive","read","sync","avatars"];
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
 const inboxId=String(body.inboxId||"");
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(inboxId))return reply({error:"Seleccioná una bandeja privada."},400);
 const {data:inbox,error:ie}=await ctx.supabase.from("private_wa_inboxes").select("id,linked_number").eq("id",inboxId).eq("account_id",ctx.accountId).eq("user_id",ctx.userId).maybeSingle();
 if(ie||!inbox)return reply({error:"Bandeja no disponible."},403);
 if(action==="pair"&&inbox.linked_number&&String(body.phone||"").replace(/\D/g,"")!==inbox.linked_number)return reply({error:"Esta bandeja pertenece a otro número. Agregá una bandeja nueva."},409);
 if(["send","new-chat","media","archive","read","sync","avatars"].includes(action)&&(!inbox.linked_number||body.linkedNumber!==inbox.linked_number))return reply({error:"Número no asociado a esta bandeja."},409);
 const {gatewayUrl:host,gatewayToken:token}=privateWASecrets();
 if(!host||!token)return action==="status"?reply(await monitoredStatus(inboxId,inbox.linked_number)):reply({error:"Servicio privado no configurado."},503);
 if(action==="pair"&&!/^\d{10,15}$/.test(String(body.phone||"").replace(/\D/g,"")))return reply({error:"Ingresá el teléfono con código de país."},400);
 if(action==="new-chat"&&(!/^\d{10,15}$/.test(String(body.phone||""))||typeof body.text!=="string"||!body.text.trim()||body.text.length>20000))return reply({error:"Ingresá un número internacional y un mensaje válido."},400);
 if(action==="send"&&(!body.chatId||(!body.text&&!body.media)))return reply({error:"Mensaje vacío."},400);
 if(action==="avatars"&&(!Array.isArray(body.chatIds)||body.chatIds.length<1||body.chatIds.length>3||body.chatIds.some(id=>typeof id!=="string"||id.length>100||!/^[0-9-]+@(c\\.us|lid)$/.test(id))))return reply({error:"Chats inválidos"},400);
 const url=new URL("/session/"+ctx.userId+"/"+inboxId+"/"+action,host);
 let response:Response;
 try{
  response=await fetch(url,{method:action==="status"?"GET":"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","X-Account-Id":ctx.accountId},...(action==="status"?{}:{body:JSON.stringify({...body,accountId:ctx.accountId,userId:ctx.userId,inboxId,expectedPhone:inbox.linked_number})}),signal:AbortSignal.timeout(action==="status"?3500:action==="avatars"?18000:action==="media"||action==="send"||action==="new-chat"?60000:30000),cache:"no-store"});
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
 return await proxy(action,body);
}catch(e){return toErrorResponse(e);}}
