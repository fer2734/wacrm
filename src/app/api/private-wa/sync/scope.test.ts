import {createHmac} from "node:crypto";
import {it,vi,expect} from "vitest";
import {POST} from "./route";
const mock=vi.hoisted(()=>({rpc:vi.fn(),key:"x".repeat(32)}));
vi.mock("@/lib/flows/admin-client",()=>({supabaseAdmin:()=>({rpc:mock.rpc})}));
vi.mock("@/lib/private-wa/secrets",()=>({privateWASecrets:()=>({callbackSecret:mock.key})}));
function request(){
 const id="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
 const body=JSON.stringify({action:"bot-list",accountId:id,userId:id,inboxId:id,linkedNumber:"12345678"});
 return new Request("https://example.org",{method:"POST",body,headers:{"x-valle-signature":createHmac("sha256",mock.key).update(body).digest("hex")}});
}
it("reads authorized bot rows in one roundtrip",async()=>{
 mock.rpc.mockResolvedValueOnce({data:{linked_number:"12345678",rows:[{chat_id:"test"}]}});
 expect(await (await POST(request())).json()).toEqual({rows:[{chat_id:"test"}]});
 expect(mock.rpc).toHaveBeenCalledTimes(1);
 expect(mock.rpc).toHaveBeenCalledWith("valle_sync_scope_v1",expect.objectContaining({p_list:true}));
});
it("checks permission and number on every callback",async()=>{
 for(const data of [null,{linked_number:"00000000"}]){
  mock.rpc.mockResolvedValueOnce({data});
  expect((await POST(request())).status).toBe(403);
 }
 expect(mock.rpc).toHaveBeenCalledTimes(2);
});
it("fails closed on a lookup error",async()=>{
 mock.rpc.mockResolvedValueOnce({error:{message:"unavailable"}});
 expect((await POST(request())).status).toBe(503);
});

function batchRequest(extra:Record<string,unknown>={}){
 const id="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
 const body=JSON.stringify({action:"batch",accountId:id,userId:id,inboxId:id,linkedNumber:"12345678",chat:{chat_id:"12345678@c.us",name:"Test",alias:"must not modify"},messages:[{message_id:"m",kind:"chat",body:"hello",sent_at:"2026-12-18T10:00:00Z"},{message_id:"protocol",kind:"protocol",sent_at:"2026-12-18T10:00:00Z"}],cursor:{id:"m",at:"2026-12-18T10:00:00Z"},...extra});
 return new Request("https://example.org",{method:"POST",body,headers:{"x-valle-signature":createHmac("sha256",mock.key).update(body).digest("hex")}});
}
it("uses one atomic scoped RPC and excludes internal events and non-WhatsApp fields",async()=>{
 mock.rpc.mockClear().mockResolvedValueOnce({data:true});
 expect((await POST(batchRequest())).status).toBe(200);
 expect(mock.rpc).toHaveBeenCalledTimes(1);
 expect(mock.rpc).toHaveBeenCalledWith("valle_private_batch_v1",expect.objectContaining({p_chat:"12345678@c.us",p_patch:{name:"Test"},p_rows:[expect.objectContaining({message_id:"m",body:"hello"})],p_cursor_id:"m"}));
});
it("does not perform a database request for invalid batches",async()=>{
 mock.rpc.mockClear();
 expect((await POST(batchRequest({messages:[{message_id:"bad"}]}))).status).toBe(400);
 expect(mock.rpc).not.toHaveBeenCalled();
});
it("fails closed on unauthorized atomic writes",async()=>{
 mock.rpc.mockClear().mockResolvedValueOnce({data:false});
 expect((await POST(batchRequest())).status).toBe(403);
 expect(mock.rpc).toHaveBeenCalledTimes(1);
});
