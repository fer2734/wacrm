import {beforeEach,expect,it,vi} from "vitest";
import {POST} from "./route";
const m=vi.hoisted(()=>({account:vi.fn(),rpc:vi.fn(),from:vi.fn(),select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn(),gateway:vi.fn()}));
vi.mock("@/lib/auth/account",()=>({getCurrentAccount:m.account,toErrorResponse:()=>new Response("error",{status:500})}));
vi.mock("@/lib/flows/admin-client",()=>({supabaseAdmin:()=>({rpc:m.rpc})}));
vi.mock("@/lib/private-wa/secrets",()=>({privateWASecrets:m.gateway}));
const id="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",user="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",account="cccccccc-cccc-cccc-cccc-cccccccccccc";
const ctx={role:"agent",userId:user,accountId:account,supabase:{from:m.from}};
beforeEach(()=>{
 vi.clearAllMocks();
 m.account.mockResolvedValue(ctx);m.from.mockReturnValue({select:m.select});m.select.mockReturnValue({eq:m.eq});m.eq.mockReturnValue({eq:m.eq,maybeSingle:m.maybeSingle});
 m.maybeSingle.mockResolvedValue({data:{id,linked_number:"12345678"}});m.rpc.mockResolvedValue({data:{enabled:false}});
});
function request(enabled:unknown=false,extra:Record<string,string>={}){
 return new Request("https://crm.example.org/api/private-wa/session",{method:"POST",headers:{"Content-Type":"application/json",...extra},body:JSON.stringify({action:"set-bot",inboxId:id,enabled})});
}
it("toggles only the authenticated advisor's selected inbox and never calls the gateway",async()=>{
 const r=await POST(request());expect(await r.json()).toEqual({enabled:false});
 expect(m.eq.mock.calls).toEqual([["id",id],["account_id",account],["user_id",user]]);
 expect(m.rpc).toHaveBeenCalledWith("valle_private_bot_toggle_v1",{p_account:account,p_user:user,p_inbox:id,p_enabled:false});
 expect(m.gateway).not.toHaveBeenCalled();
});
it("rejects another inbox and non-agent roles",async()=>{
 m.maybeSingle.mockResolvedValueOnce({data:null});expect((await POST(request())).status).toBe(403);
 m.account.mockResolvedValueOnce({...ctx,role:"admin"});expect((await POST(request())).status).toBe(403);
 expect(m.rpc).not.toHaveBeenCalled();
});
it("rejects malformed and cross-site toggles",async()=>{
 expect((await POST(request("false"))).status).toBe(400);
 expect((await POST(request(false,{"sec-fetch-site":"cross-site"}))).status).toBe(400);
 expect(m.rpc).not.toHaveBeenCalled();
});
