import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { allowedPushEndpoint, validPushKeys, pushPublicKey, sendPush } from "@/lib/notifications/web-push";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function identity() {
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user) return null;
  const {data:claims,error}=await db.auth.getClaims();
  const session=claims?.claims?.session_id;
  if(error||typeof session!=="string")return null;
  const {data:profile}=await db.from("profiles").select("account_id,account_role").eq("user_id",user.id).maybeSingle();
  if(!profile?.account_id||!["agent","admin","owner"].includes(profile.account_role))return null;
  return {user_id:user.id,session_id:session,account_id:profile.account_id};
}
function sameOrigin(req:NextRequest) { return req.headers.get("origin")==="https://crm.valleautomotores.tech"; }
export async function GET() {
  if(!await identity())return reply({error:"Iniciá sesión."},401);
  try{return reply({publicKey:pushPublicKey()});}catch{return reply({error:"Push no configurado."},503);}
}
export async function POST(req:NextRequest) {
  if(!sameOrigin(req))return reply({error:"Origen no permitido."},403);
  const id=await identity();if(!id)return reply({error:"Iniciá sesión."},401);
  try{
    const body=await req.json(), endpoint=body?.endpoint;
    if(typeof endpoint!=="string"||!allowedPushEndpoint(endpoint))return reply({error:"Navegador no compatible."},400);
    const db=supabaseAdmin();
    if(body.action==="test"){
      const {data,error}=await db.from("crm_push_devices").select("endpoint,p256dh,auth_key").eq("endpoint",endpoint).eq("user_id",id.user_id).eq("session_id",id.session_id).maybeSingle();
      if(error||!data)return reply({error:"Activá este dispositivo primero."},404);
      const status=await sendPush(data,{title:"Valle Automotores",body:"Notificaciones push activas",href:"/inbox",tag:"valle-push-test"});
      return status>=200&&status<300?reply({ok:true}):reply({error:"El servicio push no aceptó la prueba."},502);
    }
    const p256dh=body?.keys?.p256dh,auth=body?.keys?.auth;
    if(typeof p256dh!=="string"||typeof auth!=="string"||!validPushKeys(p256dh,auth))return reply({error:"Suscripción inválida."},400);
    const {data:existing,error:readError}=await db.from("crm_push_devices").select("session_id,user_id").eq("endpoint",endpoint).maybeSingle();
    if(readError)return reply({error:"No se pudo guardar el dispositivo."},503);
    if(existing?.session_id===id.session_id&&existing?.user_id===id.user_id) return reply({ok:true});
    const now=new Date().toISOString();
    const {error}=await db.from("crm_push_devices").upsert({...id,endpoint,p256dh,auth_key:auth,registered_at:now,cursor_at:now,cursor_id:"00000000-0000-0000-0000-000000000000"});
    return error?reply({error:"No se pudo guardar el dispositivo."},503):reply({ok:true});
  }catch{return reply({error:"No se pudo activar la notificación."},503);}
}
export async function DELETE(req:NextRequest){
  if(!sameOrigin(req))return reply({error:"Origen no permitido."},403);
  const id=await identity();if(!id)return reply({error:"Iniciá sesión."},401);
  try{const {endpoint}=await req.json();if(typeof endpoint!=="string")return reply({error:"Dispositivo inválido."},400);
    const {error}=await supabaseAdmin().from("crm_push_devices").delete().eq("endpoint",endpoint).eq("user_id",id.user_id);
    return error?reply({error:"No se pudo desactivar."},503):reply({ok:true});
  }catch{return reply({error:"No se pudo desactivar."},503);}
}
