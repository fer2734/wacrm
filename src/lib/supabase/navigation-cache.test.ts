import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {clearNavigationCache,navigationFetch,setNavigationScope} from "./navigation-cache";
const url="https://example.test/rest/v1/private_wa_chats";
const init={headers:{authorization:"Bearer test"}};
beforeEach(()=>{vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.test");vi.stubGlobal("window",{location:{origin:"https://crm.example.test"}});vi.stubGlobal("document",{visibilityState:"visible"});setNavigationScope("a:u:agent",true);});
afterEach(()=>{setNavigationScope("",false);vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();vi.useRealTimers();});
it("loads direct lists on browsers lacking static abort methods",async()=>{
 vi.useFakeTimers();
 vi.spyOn(AbortSignal,"timeout").mockImplementation(()=>{throw Error("unsupported")});vi.spyOn(AbortSignal,"any").mockImplementation(()=>{throw Error("unsupported")});
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const r=await navigationFetch("https://example.test/rest/v1/conversations",{...init,signal:new AbortController().signal});
 expect(await r.json()).toEqual([]);expect(fetcher).toHaveBeenCalledTimes(1);
});
it("re-reads after invalidation without exposing a discarded response",async()=>{
 vi.useFakeTimers();let release!: (response:Response)=>void;
 const fetcher=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;})).mockResolvedValueOnce(new Response('["fresh"]'));vi.stubGlobal("fetch",fetcher);
 const result=navigationFetch(url,init);
 await Promise.resolve();await Promise.resolve();
 clearNavigationCache();release(new Response('["stale"]'));
 expect(await (await result).json()).toEqual(["fresh"]);expect(fetcher).toHaveBeenCalledTimes(2);
});
it("does not retry after switching roles",async()=>{
 vi.useFakeTimers();let release!: (response:Response)=>void;
 const fetcher=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));vi.stubGlobal("fetch",fetcher);
 const result=navigationFetch(url,init);await Promise.resolve();await Promise.resolve();
 setNavigationScope("a:u:supervisor",true);release(new Response('["stale"]'));
 await expect(result).rejects.toThrow("Session or permissions changed");expect(fetcher).toHaveBeenCalledTimes(1);
});

it("does not invalidate a cached conversation after a read-only month or summary call",async()=>{
 vi.useFakeTimers();const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const convo="https://example.test/rest/v1/conversations";
 await navigationFetch(convo,init);
 await navigationFetch("https://example.test/rest/v1/rpc/valle_months",{...init,method:"POST",body:"{}"});
 await navigationFetch("https://example.test/rest/v1/rpc/get_conversation_intake_summary",{...init,method:"POST",body:"{}"});
 await navigationFetch(convo,init);expect(fetcher).toHaveBeenCalledTimes(3);
});
it("shares concurrent summary reads but revalidates subsequent requests",async()=>{
 vi.useFakeTimers();const fetcher=vi.fn(async()=>new Response("{}"));vi.stubGlobal("fetch",fetcher);
 const summary="https://example.test/rest/v1/rpc/get_conversation_intake_summary";
 const options={...init,method:"POST",body:"{}"};await Promise.all([navigationFetch(summary,options),navigationFetch(summary,options)]);
 expect(fetcher).toHaveBeenCalledTimes(1);await navigationFetch(summary,options);expect(fetcher).toHaveBeenCalledTimes(2);
});

it("does not discard unrelated cached chats when opening call history",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const convo="https://example.test/rest/v1/conversations";
 await navigationFetch(convo,init);
 await navigationFetch("https://example.test/rest/v1/rpc/valle_call_history",{...init,method:"POST",body:"{}"});
 await navigationFetch(convo,init);
 expect(fetcher).toHaveBeenCalledTimes(2);
});
it("revalidates deals instead of reloading unrelated inboxes after a call or stage change",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const convo="https://example.test/rest/v1/conversations",deals="https://example.test/rest/v1/deals";
 await navigationFetch(convo,init);await navigationFetch(url,init);await navigationFetch(deals,init);
 await navigationFetch("https://example.test/rest/v1/rpc/valle_sales_event",{...init,method:"POST",body:JSON.stringify({p_action:"attempt",p_key:"c:contact"})});
 await navigationFetch(convo,init);await navigationFetch(url,init);await navigationFetch(deals,init);
 expect(fetcher).toHaveBeenCalledTimes(5);
 await navigationFetch("https://example.test/rest/v1/rpc/set_conversation_stage",{...init,method:"POST",body:"{}"});
 await navigationFetch(convo,init);await navigationFetch(deals,init);
 expect(fetcher).toHaveBeenCalledTimes(7);
});
it("refreshes the private inbox but keeps the general inbox cached after a private call",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const convo="https://example.test/rest/v1/conversations";
 await navigationFetch(convo,init);await navigationFetch(url,init);
 await navigationFetch("https://example.test/rest/v1/rpc/valle_sales_event",{...init,method:"POST",body:JSON.stringify({p_action:"attempt",p_key:"p:5491234567890:chat@c.us"})});
 await navigationFetch(convo,init);await navigationFetch(url,init);
 expect(fetcher).toHaveBeenCalledTimes(4);
});
it("does not invalidate lists when reading expected-month history",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 await navigationFetch(url,init);
 await navigationFetch("https://example.test/rest/v1/rpc/valle_sales_event",{...init,method:"POST",body:JSON.stringify({p_action:"history",p_key:"p:5491234567890:chat@c.us"})});
 await navigationFetch(url,init);expect(fetcher).toHaveBeenCalledTimes(2);
});
