import {beforeEach,describe,expect,it,vi} from "vitest";
const h=vi.hoisted(()=>({account:vi.fn(),rpc:vi.fn()}));
vi.mock("@/lib/auth/account",()=>({
  getCurrentAccount:h.account,
  ForbiddenError:class extends Error{},
  toErrorResponse:(err:Error)=>Response.json({error:err.message},{status:403})
}));
vi.mock("@/lib/flows/admin-client",()=>({supabaseAdmin:()=>({rpc:h.rpc})}));
import {POST} from "./route";
const accountId="b16cd4cb-2330-444a-a97e-c4e11c2b104b";
const fernando="b64db5cb-ee07-41f0-89ca-6bd9e381bfb8";
const silvana="4e19cc62-ab46-449c-9235-4279c7c0d7b9";
const other="00000000-0000-0000-0000-000000000001";
const routeId="00000000-0000-0000-0000-000000000002";
const post=(body:object)=>POST(new Request("http://localhost/api/account/sales-routing",{method:"POST",body:JSON.stringify(body)}));
beforeEach(()=>{vi.resetAllMocks();h.account.mockResolvedValue({accountId,userId:fernando,role:"agent"});h.rpc.mockResolvedValue({data:[silvana],error:null});});
describe("shared sales distribution API",()=>{
 it("allows Fernando to change general routing, scoped to his own account",async()=>{
  expect((await post({userId:silvana,enabled:false})).status).toBe(200);
  expect(h.rpc).toHaveBeenCalledWith("set_sales_agent_receiving",{p_account_id:accountId,p_actor_id:fernando,p_target_id:silvana,p_enabled:false});
 });
 it("denies a normal agent before touching the database",async()=>{
  h.account.mockResolvedValue({accountId,userId:other,role:"agent"});
  expect((await post({userId:silvana,enabled:false})).status).toBe(403);
  expect(h.rpc).not.toHaveBeenCalled();
 });
 it("forwards a per-publication toggle separately from the general pool",async()=>{
  expect((await post({action:"publication-toggle",ruleId:routeId,userId:silvana,enabled:true})).status).toBe(200);
  expect(h.rpc).toHaveBeenCalledWith("set_sales_publication_receiving",{p_account_id:accountId,p_actor_id:fernando,p_route_id:routeId,p_target_id:silvana,p_enabled:true});
 });
 it("uses the Meta identifier from account-scoped detected data instead of trusting a supplied ID",async()=>{
  h.rpc.mockResolvedValueOnce({data:[{ref_key:"ad:123",source_type:"ad",source_id:"123",source_url:"https://fb.me/gol",label:"Gol"}],error:null}).mockResolvedValueOnce({data:routeId,error:null});
  expect((await post({action:"publication-create",detectionKey:"ad:123",source_id:"999",assignees:[silvana]})).status).toBe(200);
  expect(h.rpc).toHaveBeenLastCalledWith("create_sales_publication_route",expect.objectContaining({p_source_id:"123",p_source_url:"https://fb.me/gol",p_assignees:[silvana]}));
 });
 it("rejects unsafe links and empty pools in new rules",async()=>{
  expect((await post({action:"publication-create",url:"https://facebook.com.evil.test/gol",assignees:[silvana]})).status).toBe(400);
  expect((await post({action:"publication-create",url:"https://fb.me/gol",assignees:[]})).status).toBe(400);
  expect(h.rpc).not.toHaveBeenCalled();
 });
});
