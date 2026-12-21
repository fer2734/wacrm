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
