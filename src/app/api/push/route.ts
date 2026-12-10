import {createClient} from "@/lib/supabase/server";
import {supabaseAdmin} from "@/lib/flows/admin-client";
import {NextResponse} from "next/server";
const result=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
function endpointOK(raw:unknown):raw is string{
 if(typeof raw!=="string"||raw.length>2048)return false;
 try{const u=new URL(raw);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&(u.hostname==="fcm.googleapis.com"||u.hostname==="updates.push.services.mozilla.com"||u.hostname==="web.push.apple.com"||u.hostname.endsWith(".push.apple.com")||u.hostname.endsWith(".notify.windows.com"));}catch{return false}
}
function keyOK(value:unknown,size:number){return typeof value==="string"&&/^[A-Za-z0-9_-]+={0,2}$/.test(value)&&Buffer.from(value,"base64url").length===size}
async function identity(){
 const sb=await createClient();const {data:{user},error}=await sb.auth.getUser();
 if(error||!user)return null;
 const {data:profile}=await supabaseAdmin().from("profiles").select("account_id,account_role").eq("user_id",user.id).maybeSingle();
 if(!profile||!["owner","admin","agent"].includes(profile.account_role))return null;
 return {userId:user.id,accountId:profile.account_id};
}
function crossSite(req:Request){const s=req.headers.get("sec-fetch-site");return s!==null&&!["same-origin","none"].includes(s)}
export async function GET(){
 if(process.env.VALLE_PUSH_ENABLED==="false")return result({error:"Servicio de avisos no habilitado"},503);
 if(!await identity())return result({error:"No autorizado"},401);
 const {data,error}=await supabaseAdmin().functions.invoke("valle-push",{body:{action:"public-key"}});
 if(error||typeof data?.publicKey!=="string")return result({error:"Servicio de avisos no configurado"},503);
 return result({publicKey:data.publicKey});
}
export async function POST(req:Request){
 if(process.env.VALLE_PUSH_ENABLED==="false")return result({error:"Servicio de avisos no habilitado"},503);
 if(crossSite(req))return result({error:"Origen inválido"},403);
 const who=await identity();if(!who)return result({error:"No autorizado"},401);
 const data=await req.json().catch(()=>null);
 if(!data||!endpointOK(data.endpoint)||!keyOK(data.keys?.p256dh,65)||!keyOK(data.keys?.auth,16))return result({error:"Suscripción inválida"},400);
 const db=supabaseAdmin();
 const {data:existing,error:read}=await db.from("valle_push_devices").select("id,user_id,account_id").eq("endpoint",data.endpoint).maybeSingle();
 if(read)return result({error:"No se pudo consultar el dispositivo"},503);
 if(existing&&(existing.user_id!==who.userId||existing.account_id!==who.accountId))return result({error:"Volvé a vincular este dispositivo"},409);
 const entry={user_id:who.userId,account_id:who.accountId,endpoint:data.endpoint,p256dh:data.keys.p256dh,auth_key:data.keys.auth};
 const write=existing?await db.from("valle_push_devices").update(entry).eq("id",existing.id).eq("user_id",who.userId).eq("account_id",who.accountId):await db.from("valle_push_devices").insert(entry);
 if(write.error)return result({error:"No se pudo activar el dispositivo"},503);
 return result({ok:true});
}
export async function DELETE(req:Request){
 if(crossSite(req))return result({error:"Origen inválido"},403);
 const who=await identity();if(!who)return result({error:"No autorizado"},401);
 const data=await req.json().catch(()=>null);
 if(!endpointOK(data?.endpoint))return result({error:"Dispositivo inválido"},400);
 const {error}=await supabaseAdmin().from("valle_push_devices").delete().eq("endpoint",data.endpoint).eq("user_id",who.userId).eq("account_id",who.accountId);
 return error?result({error:"No se pudo quitar el dispositivo"},503):result({ok:true});
}
