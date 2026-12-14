import {getCurrentAccount,toErrorResponse} from "@/lib/auth/account";
import {privateWASecrets} from "@/lib/private-wa/secrets";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff"};
const fail=(status:number)=>new Response("Archivo no disponible",{status,headers});
export async function GET(req:Request){
 try{
  if(req.headers.get("sec-fetch-site")==="cross-site")return fail(403);
  const id=new URL(req.url).searchParams.get("id")||"";
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))return fail(400);
  const ctx=await getCurrentAccount();
  // All origin identifiers are taken from the authorized immutable snapshot, never from request input.
  const {data:r,error}=await ctx.supabase.from("private_wa_shared_history").select("source_user_id,source_inbox_id,source_phone,source_chat_id,source_message_id,has_media").eq("id",id).eq("account_id",ctx.accountId).eq("recipient_id",ctx.userId).eq("has_media",true).maybeSingle();
  if(error||!r)return fail(404);
  const {gatewayUrl:host,gatewayToken:token}=privateWASecrets();
  if(!host||!token)return fail(503);
  const url=new URL("/session/"+r.source_user_id+"/"+r.source_inbox_id+"/media",host);
  const response=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","X-Account-Id":ctx.accountId},body:JSON.stringify({accountId:ctx.accountId,userId:r.source_user_id,inboxId:r.source_inbox_id,expectedPhone:r.source_phone,linkedNumber:r.source_phone,chatId:r.source_chat_id,messageId:r.source_message_id}),signal:AbortSignal.timeout(60000),cache:"no-store"});
  if(!response.ok)return fail(response.status===413?413:404);
  const type=response.headers.get("content-type")||"application/octet-stream";
  const allowed=/^(image\/(jpeg|png|webp|gif)|audio\/[a-z0-9.+-]+|video\/(mp4|webm)|application\/pdf)(;|$)/i.test(type);
  return new Response(response.body,{headers:{...headers,"Content-Type":allowed?type:"application/octet-stream","Content-Disposition":allowed?"inline":"attachment"}});
 }catch(e){if(e instanceof Error&&["TimeoutError","AbortError"].includes(e.name))return fail(503);return toErrorResponse(e);}
}
