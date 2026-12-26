import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { checkRateLimit } from "@/lib/rate-limit";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const MAX=16*1024*1024;
const VERSION="small-es-valle-v3";
const OLD="base-es-valle-v2";
const headers={"Cache-Control":"no-store"};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
const ok=(data:unknown)=>NextResponse.json(data,{headers});
function hash(input:string|Buffer){return createHash("sha256").update(input).digest("hex");}
function key(req:Request,legacy=false){const value=new URL(req.url).searchParams.get("source");return value&&value.length<=2048?hash(legacy?value:VERSION+"\n"+value):null;}
function cross(req:Request){return req.headers.get("sec-fetch-site")==="cross-site";}
type Saved={original_text:string;corrected_text:string|null;model_version:string};
function saved(row:Saved){return {text:row.corrected_text??row.original_text,original:row.original_text,corrected:row.corrected_text!==null,model:row.model_version,saved:true};}
export async function GET(req:Request){
 try{
  const {accountId,userId,supabase}=await requireRole("agent");
  const source=key(req);if(!source||cross(req))return fail("Solicitud inválida",400);
  const {data,error}=await supabase.from("audio_transcriptions").select("original_text,corrected_text,model_version").eq("account_id",accountId).eq("user_id",userId).eq("source_key",source).maybeSingle();
  if(error)return fail("No se pudo consultar el texto guardado",503);
  if(data)return ok(saved(data));
  const old=await supabase.from("audio_transcriptions").select("original_text,corrected_text,model_version").eq("account_id",accountId).eq("user_id",userId).eq("source_key",key(req,true)!).maybeSingle();
  if(old.error)return fail("No se pudo consultar el texto anterior",503);
  return ok(old.data?saved(old.data):{text:null});
 }catch(e){return toErrorResponse(e);}
}
export async function PATCH(req:Request){
 try{
  const {accountId,userId,supabase}=await requireRole("agent");
  const source=key(req,new URL(req.url).searchParams.get("model")===OLD);if(!source||cross(req)||!req.headers.get("content-type")?.startsWith("application/json"))return fail("Solicitud inválida",400);
  if(!checkRateLimit("transcribe-edit:"+userId,{limit:30,windowMs:60000}).success)return fail("Demasiadas solicitudes",429);
  if(Number(req.headers.get("content-length"))>100000)return fail("Texto demasiado largo",413);
  const raw=await req.text();if(raw.length>100000)return fail("Texto demasiado largo",413);
  let body;try{body=JSON.parse(raw);}catch{return fail("Solicitud inválida",400);}
  if(typeof body?.text!=="string"||!body.text.trim()||body.text.length>24000)return fail("Texto inválido",400);
  const {data,error}=await supabase.from("audio_transcriptions").update({corrected_text:body.text.trim(),updated_at:new Date().toISOString()}).eq("account_id",accountId).eq("user_id",userId).eq("source_key",source).select("original_text,corrected_text,model_version").maybeSingle();
  if(error)return fail("No se pudo guardar la corrección",503);
  return data?ok(saved(data)):fail("Transcripción no encontrada",404);
 }catch(e){return toErrorResponse(e);}
}
export async function POST(req:Request){
 try{
  const {accountId,userId,supabase}=await requireRole("agent");
  const source=key(req);
  const params=new URL(req.url).searchParams;
  const force=params.get("force")==="1";
  const replaceCorrected=force&&params.get("replaceCorrected")==="1";
  if(!source||cross(req)||req.headers.get("content-type")!=="application/octet-stream")return fail("Solicitud inválida",400);
  if(!checkRateLimit("transcribe:"+userId,{limit:12,windowMs:60000}).success)return fail("Demasiadas solicitudes. Probá nuevamente en un minuto.",429);
  const own=()=>supabase.from("audio_transcriptions").select("original_text,corrected_text,model_version,updated_at").eq("account_id",accountId).eq("user_id",userId);
  const existing=await own().eq("source_key",source).maybeSingle();
  if(existing.error)return fail("No se pudo consultar el texto guardado",503);
  if(existing.data&&!force)return ok(saved(existing.data));
  if(force&&existing.data?.corrected_text!=null&&!replaceCorrected)return fail("Confirmá que querés reemplazar el texto corregido manualmente.",409);
  if(Number(req.headers.get("content-length"))>MAX)return fail("Audio de hasta 16 MB",413);
  const reader=req.body?.getReader();
  if(!reader)return fail("Audio vacío",400);
  const chunks:Uint8Array[]=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();return fail("Audio de hasta 16 MB",413);}chunks.push(value);}
  if(!size)return fail("Audio vacío",400);
  const body=Buffer.concat(chunks),audioHash=hash(body);
  let result:string|undefined;
  if(!force){
   const cached=await own().eq("audio_sha256",audioHash).eq("model_version",VERSION).limit(1).maybeSingle();
   if(cached.error)return fail("No se pudo consultar la base de datos",503);
   result=cached.data?.original_text;
  }
  if(result===undefined){
   try{
    // Each forced request gets a new scoped cache key in the local transcriber.
    const scope=accountId+":"+userId+(force?":retranscribe:"+randomUUID():"");
    const res=await fetch("http://valle-transcriber:8080/transcribe",{method:"POST",headers:{"Content-Type":"application/octet-stream","X-User-Scope":scope},body,signal:AbortSignal.timeout(230000),cache:"no-store"});
    const data=await res.json().catch(()=>null);
    if(!res.ok)return fail(typeof data?.error==="string"?data.error:"No se pudo transcribir.",res.status===429?429:res.status===413?413:422);
    if(data?.model!==VERSION||typeof data?.text!=="string"||data.text.length>24000)return fail("Respuesta inválida",502);
    result=data.text;
   }catch{return fail("Transcriptor temporalmente no disponible. Probá nuevamente.",503);}
  }
  if(typeof result!=="string")return fail("Respuesta inválida",502);
  if(force){
   if(!result.trim())return fail("No se detectó voz al retranscribir. Se conservó el texto anterior.",422);
   const patch={audio_sha256:audioHash,original_text:result,corrected_text:null,model_version:VERSION,updated_at:new Date().toISOString()};
   if(existing.data){
    // Do not overwrite a correction or retranscription saved while the audio was processing.
    const changed=await supabase.from("audio_transcriptions").update(patch).eq("account_id",accountId).eq("user_id",userId).eq("source_key",source).eq("updated_at",existing.data.updated_at).select("original_text,corrected_text,model_version").maybeSingle();
    if(changed.error)return fail("No se pudo guardar la nueva transcripción. Se conservó la anterior.",503);
    if(!changed.data)return fail("La transcripción cambió mientras se procesaba. Actualizá e intentá nuevamente.",409);
    return ok(saved(changed.data));
   }
   const created=await supabase.from("audio_transcriptions").insert({account_id:accountId,user_id:userId,source_key:source,...patch}).select("original_text,corrected_text,model_version").maybeSingle();
   if(created.error?.code==="23505")return fail("La transcripción cambió mientras se procesaba. Actualizá e intentá nuevamente.",409);
   if(created.error||!created.data)return fail("No se pudo guardar la nueva transcripción. Se conservó la anterior.",503);
   return ok(saved(created.data));
  }
  const insert=await supabase.from("audio_transcriptions").upsert({account_id:accountId,user_id:userId,source_key:source,audio_sha256:audioHash,original_text:result,model_version:VERSION},{onConflict:"account_id,user_id,source_key",ignoreDuplicates:true});
  if(insert.error)return ok({text:result,original:result,saved:false,corrected:false,model:VERSION});
  const final=await own().eq("source_key",source).maybeSingle();
  return ok(final.data?saved(final.data):{text:result,original:result,saved:false,corrected:false,model:VERSION});
 }catch(e){return toErrorResponse(e);}
}
