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
