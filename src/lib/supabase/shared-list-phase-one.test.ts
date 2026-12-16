import { beforeEach, afterEach, expect, it, vi } from "vitest";
import {readSharedList,setSharedScope,markSharedChange,resetSharedLists} from "./shared-list-cache";
beforeEach(()=>{
 vi.stubGlobal("document",{visibilityState:"visible"});
 resetSharedLists();
 setSharedScope("account:agent:inbox",true);
});
afterEach(()=>{vi.unstubAllGlobals();});
const options=()=>({
 identity:"account:agent",key:"all",table:"conversations",
 id:(s:string)=>s,sort:(a:string,b:string)=>a.localeCompare(b),
 full:vi.fn(async()=>["a","b"]),delta:vi.fn(async(_ids:string[])=>[] as string[])
});
it("shares one fetch and reconciles reassigned rows without a full reload",async()=>{
 const o=options();
 const [a,b]=await Promise.all([readSharedList(o),readSharedList(o)]);
 expect(a).toEqual(b);
 expect(o.full).toHaveBeenCalledTimes(1);
 markSharedChange({table:"conversation_row",rowId:"a"});
 expect(await readSharedList(o)).toEqual(["b"]);
 expect(o.delta).toHaveBeenCalledWith(["a"]);
 expect(o.full).toHaveBeenCalledTimes(1);
});
it("survives a cancelled first view",async()=>{
 const o=options();
 o.full.mockRejectedValueOnce(new DOMException("cancel","AbortError"));
 const [a,b]=await Promise.allSettled([readSharedList(o),readSharedList(o)]);
 expect(a.status).toBe("rejected");
 expect(b).toEqual({status:"fulfilled",value:["a","b"]});
});
it("discards pending data after session change",async()=>{
 const o=options();
 const results=Promise.allSettled([readSharedList(o),readSharedList(o)]);
 setSharedScope("account:other:inbox",true);
 expect((await results).every(r=>r.status==="rejected")).toBe(true);
});
it("does not share snapshots across linked numbers",async()=>{
 const o={...options(),table:"private_wa_chats"};
 await Promise.all(["one","two"].map(linked=>readSharedList({...o,linked})));
 expect(o.full).toHaveBeenCalledTimes(2);
});
