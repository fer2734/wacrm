import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { checkRateLimit } from "@/lib/rate-limit";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const MAX=16*1024*1024;
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){
 try{
  const {accountId,userId}=await requireRole("agent");
  if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("content-type")!=="application/octet-stream")return fail("Solicitud inválida",400);
  if(!checkRateLimit("transcribe:"+userId,{limit:12,windowMs:60000}).success)return fail("Demasiadas solicitudes. Probá nuevamente en un minuto.",429);
  if(Number(req.headers.get("content-length"))>MAX)return fail("Audio de hasta 16 MB",413);
  const reader=req.body?.getReader();
  if(!reader)return fail("Audio vacío",400);
  const chunks:Uint8Array[]=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX){await reader.cancel();return fail("Audio de hasta 16 MB",413);}chunks.push(value);}
  if(!size)return fail("Audio vacío",400);
  const body=Buffer.concat(chunks);
  try{
   const res=await fetch("http://valle-transcriber:8080/transcribe",{method:"POST",headers:{"Content-Type":"application/octet-stream","X-User-Scope":accountId+":"+userId},body,signal:AbortSignal.timeout(230000),cache:"no-store"});
   const data=await res.json().catch(()=>null);
   if(!res.ok)return fail(typeof data?.error==="string"?data.error:"No se pudo transcribir.",res.status===429?429:res.status===413?413:422);
   if(typeof data?.text!=="string")return fail("Respuesta inválida",502);
   return NextResponse.json({text:data.text},{headers:{"Cache-Control":"no-store"}});
  }catch{return fail("Transcriptor temporalmente no disponible. Probá nuevamente.",503);}
 }catch(e){return toErrorResponse(e);}
}
