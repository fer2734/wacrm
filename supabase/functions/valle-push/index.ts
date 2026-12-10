import webpush from "npm:web-push@3.6.7";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db=createClient(Deno.env.get("SUPABASE_URL")!,key,{auth:{persistSession:false,autoRefreshToken:false}});
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const allowed=new Set(["conversation_assigned","client_transferred","followup_due","agenda_reminder","internal_message","whatsapp_disconnected","bot_error"]);
function validEndpoint(raw:string){try{const u=new URL(raw);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&(u.hostname==="fcm.googleapis.com"||u.hostname==="updates.push.services.mozilla.com"||u.hostname==="web.push.apple.com"||u.hostname.endsWith(".push.apple.com")||u.hostname.endsWith(".notify.windows.com"));}catch{return false}}
async function keys(){
 let {data,error}=await db.from("valle_push_keys").select("public_key,private_key").eq("id",1).maybeSingle();
 if(error)throw new Error("Push keys unavailable");
 if(!data){
  const k=webpush.generateVAPIDKeys();
  const write=await db.from("valle_push_keys").upsert({id:1,public_key:k.publicKey,private_key:k.privateKey},{onConflict:"id",ignoreDuplicates:true});
  if(write.error)throw new Error("Push key setup failed");
  const read=await db.from("valle_push_keys").select("public_key,private_key").eq("id",1).single();
  if(read.error)throw new Error("Push key read failed");data=read.data;
 }
 return data;
}
Deno.serve(async req=>{
 if(req.method!=="POST"||!key||req.headers.get("authorization")!=="Bearer "+key)return json({error:"Forbidden"},403);
 try{
  const input=await req.json();
  if(input.action==="public-key"){const k=await keys();return json({publicKey:k.public_key});}
  if(input.action!=="dispatch")return json({error:"Unknown action"},400);
  const {data:events,error}=await db.rpc("valle_push_candidates");
  if(error)throw new Error("Push candidates unavailable");
  if(!events?.length)return json({processed:0});
  const k=await keys();let sent=0;
  for(const ev of events.slice(0,10)){
   if(!allowed.has(ev.event_type))continue;
   const {data:device}=await db.from("valle_push_devices").select("id,endpoint,p256dh,auth_key,user_id,account_id").eq("id",ev.device_id).maybeSingle();
   if(!device||!validEndpoint(device.endpoint))continue;
   const {data:member}=await db.from("profiles").select("account_role").eq("user_id",device.user_id).eq("account_id",device.account_id).maybeSingle();
   if(!member||!["owner","admin","agent"].includes(member.account_role))continue;
   const {data:claim,error:ce}=await db.from("valle_push_deliveries").upsert({device_id:device.id,event_key:ev.event_key,event_type:ev.event_type},{onConflict:"device_id,event_key",ignoreDuplicates:true}).select("device_id").maybeSingle();
   if(ce||!claim)continue;
   let status="sent";
   try{
    await webpush.sendNotification({endpoint:device.endpoint,keys:{p256dh:device.p256dh,auth:device.auth_key}},JSON.stringify({type:ev.event_type,title:ev.title,body:ev.body,url:ev.url,tag:ev.event_key}),{vapidDetails:{subject:"https://crm.valleautomotores.tech",publicKey:k.public_key,privateKey:k.private_key},TTL:180,timeout:8000});sent++;
   }catch(err){
    const code=(err as {statusCode?:number}).statusCode;
    if(code===404||code===410){await db.from("valle_push_devices").delete().eq("id",device.id);continue;}
    status=code&&code<500?"failed":"uncertain";
   }
   await db.from("valle_push_deliveries").update({status}).eq("device_id",device.id).eq("event_key",ev.event_key);
  }
  return json({processed:events.length,sent});
 }catch{return json({error:"Push operation failed"},500)}
});
