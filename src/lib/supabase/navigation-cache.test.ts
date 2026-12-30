import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {clearNavigationCache,navigationFetch,setNavigationScope,invalidateNavigationCache,setInboxMessageRealtime,navigationResourceStamp,peekPrivateChatRead,getInboxThread,inboxThreadStamp,inboxThreadRevision,saveInboxThread} from "./navigation-cache";
const url="https://example.test/rest/v1/private_wa_chats";
const init={headers:{authorization:"Bearer test"}};
beforeEach(()=>{vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.test");vi.stubGlobal("window",{location:{origin:"https://crm.example.test"}});vi.stubGlobal("document",{visibilityState:"visible"});setNavigationScope("a:u:agent",true);});
afterEach(()=>{setInboxMessageRealtime(false);setNavigationScope("",false);vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();vi.useRealTimers();});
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


it("reuses authorized general chat windows, and invalidates only the changed conversation",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 setInboxMessageRealtime(true);
 const a="https://example.test/rest/v1/messages?conversation_id=eq.a&limit=80";
 const b="https://example.test/rest/v1/messages?conversation_id=eq.b&limit=80";
 await navigationFetch(a,init);await navigationFetch(b,init);
 await navigationFetch(a,init);expect(fetcher).toHaveBeenCalledTimes(2);
 invalidateNavigationCache("messages",{broadcast:true}); // generic account notice
 await navigationFetch(a,init);expect(fetcher).toHaveBeenCalledTimes(2);
 invalidateNavigationCache("messages",{conversationId:"b"}); // actual authorized row event
 await navigationFetch(a,init);await navigationFetch(b,init);expect(fetcher).toHaveBeenCalledTimes(3);
 setInboxMessageRealtime(false);
 await navigationFetch(a,init);await navigationFetch(a,init);expect(fetcher).toHaveBeenCalledTimes(5);
});

it("keeps private chat windows isolated by linked number and chat",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const a="https://example.test/rest/v1/private_wa_messages?chat_id=eq.a&linked_number=eq.1";
 const b="https://example.test/rest/v1/private_wa_messages?chat_id=eq.a&linked_number=eq.2";
 await navigationFetch(a,init);await navigationFetch(b,init);await navigationFetch(a,init);expect(fetcher).toHaveBeenCalledTimes(2);
 invalidateNavigationCache("private_wa_messages",{chatId:"a",linkedNumber:"2"});
 await navigationFetch(a,init);await navigationFetch(b,init);expect(fetcher).toHaveBeenCalledTimes(3);
 setNavigationScope("a:other:agent",true);
 await navigationFetch(a,init);expect(fetcher).toHaveBeenCalledTimes(4);
});

it("keeps assignment history after an unread conversation update, then refreshes on actual history changes",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const history="https://example.test/rest/v1/contact_stage_history?contact_id=eq.a&event_type=eq.assignment";
 const stamp=navigationResourceStamp(["contact_stage_history"]);
 await navigationFetch(history,init);invalidateNavigationCache("conversations");
 expect(navigationResourceStamp(["contact_stage_history"])).toEqual(stamp);
 await navigationFetch(history,init);expect(fetcher).toHaveBeenCalledTimes(1);
 invalidateNavigationCache("contact_stage_history");
 expect(navigationResourceStamp(["contact_stage_history"])).not.toEqual(stamp);
 await navigationFetch(history,init);expect(fetcher).toHaveBeenCalledTimes(2);
 setNavigationScope("a:u:agent",false);
 expect(navigationResourceStamp(["contact_stage_history"])).toBeNull();
});

it("shares the team identity lookup but never caches unrelated profile reads",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const profiles="https://example.test/rest/v1/profiles?select=user_id%2Cfull_name%2Caccount_role&account_id=eq.a";
 const unrelated="https://example.test/rest/v1/profiles?select=*&user_id=eq.u";
 await navigationFetch(profiles,init);await navigationFetch(profiles,init);
 await navigationFetch(unrelated,init);await navigationFetch(unrelated,init);expect(fetcher).toHaveBeenCalledTimes(3);
 invalidateNavigationCache("profiles");await navigationFetch(profiles,init);expect(fetcher).toHaveBeenCalledTimes(4);
});

it("only caches existence of shared private history, not shared message contents",async()=>{
 const fetcher=vi.fn(async()=>new Response("[]"));vi.stubGlobal("fetch",fetcher);
 const presence="https://example.test/rest/v1/private_wa_shared_history?select=id&conversation_id=eq.a";
 const bodies="https://example.test/rest/v1/private_wa_shared_history?select=body&conversation_id=eq.a";
 await navigationFetch(presence,init);await navigationFetch(presence,init);
 await navigationFetch(bodies,init);await navigationFetch(bodies,init);
 expect(fetcher).toHaveBeenCalledTimes(3);
});

it("hydrates private notes only from the exact authorized chat cache",async()=>{
 const params=new URLSearchParams({select:"id,body,audio_path,created_at",account_id:"eq.a",user_id:"eq.u",linked_number:"eq.55",chat_id:"eq.c",order:"created_at.desc"});
 const fetcher=vi.fn(async()=>new Response('[{"id":"n"}]'));vi.stubGlobal("fetch",fetcher);
 await navigationFetch("https://example.test/rest/v1/private_wa_notes?"+params,init);
 expect(peekPrivateChatRead("private_wa_notes","a","u","55","c","i")).toEqual([{id:"n"}]);
 expect(peekPrivateChatRead("private_wa_notes","a","u","55","other","i")).toBeUndefined();
 invalidateNavigationCache("private_wa_notes",{chatId:"c",linkedNumber:"55"});
 expect(peekPrivateChatRead("private_wa_notes","a","u","55","c","i")).toBeUndefined();
});
it("reuses general thread windows only while both realtime and authorization are live",()=>{
 setInboxMessageRealtime(true);
 saveInboxThread("c",inboxThreadStamp(),inboxThreadRevision("c"),[],{});
 expect(getInboxThread("c")?.messages).toEqual([]);
 invalidateNavigationCache("messages",{conversationId:"other"});
 expect(getInboxThread("c")?.dirty).toBe(false);
 invalidateNavigationCache("messages",{conversationId:"c"});
 expect(getInboxThread("c")?.dirty).toBe(true);
 invalidateNavigationCache("messages",{conversationId:"c",structural:true});
 expect(getInboxThread("c")).toBeUndefined();
 saveInboxThread("c",inboxThreadStamp(),inboxThreadRevision("c"),[],{});
 setInboxMessageRealtime(false);
 expect(getInboxThread("c")).toBeUndefined();
});
