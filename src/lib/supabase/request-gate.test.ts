import {expect,it,vi} from "vitest";
import {createRequestGate} from "./request-gate";
const deferred=()=>{let release!:()=>void;const task=new Promise<void>(r=>{release=r;});return {task,release};};
it("reserves capacity for writes and bounds background work",async()=>{
 const g=createRequestGate(2,1),a=deferred(),b=deferred(),c=deferred(),seen:string[]=[];
 const first=g.run("background",async()=>{seen.push("bg");await a.task;});
 const pending=g.run("background",async()=>{seen.push("bg2");});
 const read=g.run("interactive",async()=>{seen.push("read");await b.task;});
 const write=g.run("write",async()=>{seen.push("write");await c.task;});
 await Promise.resolve();expect(seen).toEqual(["bg","read","write"]);
 a.release();b.release();c.release();await Promise.all([first,pending,read,write]);expect(seen).toEqual(["bg","read","write","bg2"]);
});
it("discards a cancelled queued query without issuing it",async()=>{
 const g=createRequestGate(1,1),a=deferred(),abort=new AbortController(),work=vi.fn(async()=>{});
 const first=g.run("interactive",()=>a.task),second=g.run("interactive",work,abort.signal);
 abort.abort();await expect(second).rejects.toMatchObject({name:"AbortError"});a.release();await first;expect(work).not.toHaveBeenCalled();
});

it("allocates an extra slot to a conversation or message read and retains the write slot",async()=>{
 const g=createRequestGate(2,1),a=deferred(),b=deferred(),c=deferred(),d=deferred(),seen:string[]=[];
 const bg=g.run("background",async()=>{seen.push("bg");await a.task;});
 const meta=g.run("interactive",async()=>{seen.push("meta");await b.task;});
 const queued=g.run("interactive",async()=>{seen.push("queued");});
 const chat=g.run("foreground",async()=>{seen.push("chat");await c.task;});
 const write=g.run("write",async()=>{seen.push("write");await d.task;});
 await Promise.resolve();expect(seen).toEqual(["bg","meta","chat","write"]);
 a.release();b.release();c.release();d.release();await Promise.all([bg,meta,queued,chat,write]);expect(seen).toEqual(["bg","meta","chat","write","queued"]);
});
