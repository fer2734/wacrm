import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h=vi.hoisted(()=>({
 row:null as Record<string,unknown>|null,
 cacheReads:0,
 writes:[] as {op:string;payload:Record<string,unknown>;filters:Record<string,unknown>}[],
 conflict:false,
}));
vi.mock("next/server",()=>({NextResponse:{json:(body:unknown,init?:{status?:number})=>({body,status:init?.status??200})}}));
vi.mock("@/lib/rate-limit",()=>({checkRateLimit:()=>({success:true})}));
vi.mock("@/lib/auth/account",()=>({
 requireRole:async()=>({
  accountId:"acc-a",userId:"user-a",
  supabase:{from:()=>{
   const query=(op="read",payload:Record<string,unknown>={})=>{
    const filters:Record<string,unknown>={};
    const q={
     eq:(key:string,value:unknown)=>{filters[key]=value;return q;},
     limit:()=>q,
     select:()=>q,
     maybeSingle:async()=>{
      if(op==="read"){
       if("audio_sha256" in filters)h.cacheReads++;
       return {data:h.row,error:null};
      }
      h.writes.push({op,payload,filters});
      if(h.conflict)return {data:null,error:null};
      h.row={...h.row,...payload};
      return {data:h.row,error:null};
     },
    };
    return q;
   };
   return {select:()=>query(),update:(payload:Record<string,unknown>)=>query("update",payload),insert:(payload:Record<string,unknown>)=>query("insert",payload)};
  }},
 }),
 toErrorResponse:()=>({status:500,body:{error:"Unexpected error"}}),
}));

import { POST } from "./route";
const original={original_text:"Texto anterior",corrected_text:null,model_version:"small-es-valle-v3",updated_at:"2026-12-26T20:00:00Z"};
function post(query=""){
 return POST(new Request("http://local/api/ai/transcribe?source=test"+query,{
  method:"POST",headers:{"Content-Type":"application/octet-stream"},body:new Uint8Array([1,2,3]),
 })) as unknown as Promise<{status:number;body:Record<string,unknown>}>;
}
function mockEngine(text="Texto nuevo",status=200){
 const fetcher=vi.fn(async()=>new Response(JSON.stringify({text,model:"small-es-valle-v3",error:"Problema del transcriptor"}),{status}));
 vi.stubGlobal("fetch",fetcher);
 return fetcher;
}
beforeEach(()=>{h.row={...original};h.cacheReads=0;h.writes=[];h.conflict=false;});
afterEach(()=>vi.unstubAllGlobals());

describe("retranscripción de audios",()=>{
 it("devuelve la transcripción guardada en una solicitud habitual",async()=>{
  const engine=mockEngine();
  const res=await post();
  expect(res.status).toBe(200);expect(res.body.text).toBe("Texto anterior");
  expect(engine).not.toHaveBeenCalled();expect(h.writes).toEqual([]);
 });
 it("fuerza una transcripción nueva, omite la caché y actualiza sólo la fila del usuario",async()=>{
  const engine=mockEngine();
  const res=await post("&force=1");
  expect(res.status).toBe(200);expect(res.body).toMatchObject({text:"Texto nuevo",saved:true,corrected:false});
  expect(h.cacheReads).toBe(0);expect(engine).toHaveBeenCalledOnce();
  expect(engine).toHaveBeenCalledWith("http://valle-transcriber:8080/transcribe",expect.objectContaining({headers:expect.objectContaining({"X-User-Scope":expect.stringMatching(/^acc-a:user-a:retranscribe:/)})}));
  expect(h.writes).toHaveLength(1);
  expect(h.writes[0]).toMatchObject({op:"update",payload:{original_text:"Texto nuevo",corrected_text:null},filters:{account_id:"acc-a",user_id:"user-a",source_key:expect.any(String),updated_at:original.updated_at}});
 });
 it("no reemplaza una corrección manual sin confirmación explícita",async()=>{
  h.row={...original,corrected_text:"Texto corregido"};
  const engine=mockEngine();
  const res=await post("&force=1");
  expect(res.status).toBe(409);expect(engine).not.toHaveBeenCalled();expect(h.writes).toEqual([]);
 });
 it("reemplaza una corrección manual sólo tras confirmación",async()=>{
  h.row={...original,corrected_text:"Texto corregido"};
  mockEngine();
  const res=await post("&force=1&replaceCorrected=1");
  expect(res.status).toBe(200);expect(res.body.text).toBe("Texto nuevo");expect(h.row?.corrected_text).toBeNull();
 });
 it("conserva el texto anterior si falla el transcriptor",async()=>{
  mockEngine("",503);
  const res=await post("&force=1");
  expect(res.status).not.toBe(200);expect(h.row).toEqual(original);expect(h.writes).toEqual([]);
 });
 it("no reemplaza el texto por una transcripción vacía",async()=>{
  mockEngine("");
  const res=await post("&force=1");
  expect(res.status).toBe(422);expect(h.writes).toEqual([]);
 });
 it("no sobrescribe una modificación concurrente",async()=>{
  h.conflict=true;mockEngine();
  const res=await post("&force=1");
  expect(res.status).toBe(409);expect(h.row).toEqual(original);
 });
 it("crea una transcripción nueva si no existe la versión actual",async()=>{
  h.row=null;mockEngine();
  const res=await post("&force=1");
  expect(res.status).toBe(200);expect(h.cacheReads).toBe(0);
  expect(h.writes[0]).toMatchObject({op:"insert",payload:{account_id:"acc-a",user_id:"user-a",original_text:"Texto nuevo",source_key:expect.any(String)}});
 });
});
