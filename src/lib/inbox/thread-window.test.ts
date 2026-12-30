import {describe,expect,it} from "vitest";
import type {Message} from "@/types";
import {ThreadWindowCache,resolveThreadDelta,ThreadAccessError} from "./thread-window";
const msg=(id:string,created_at:string,conversation_id="c")=>({id,created_at,conversation_id} as Message);
const older=msg("a","2026-12-30T12:00:00Z"), recent=msg("b","2026-12-30T12:01:00Z"), newest=msg("d","2026-12-30T12:02:00Z");
describe("authorized recent thread windows",()=>{
 it("reuses a loaded chat immediately, marks updates dirty, and removes revoked windows",()=>{
  const cache=new ThreadWindowCache();cache.save("c","account:user:role",cache.version("c"),[older,recent],{a:"1",b:"2"},100);
  expect(cache.get("c","account:user:role",200)?.messages).toEqual([older,recent]);
  cache.invalidate("c");expect(cache.get("c","account:user:role",300)?.dirty).toBe(true);
  cache.removeMessage("c","a");expect(cache.get("c","account:user:role",301)?.messages).toEqual([recent]);
  cache.invalidate("c",true);expect(cache.get("c","account:user:role",400)).toBeUndefined();
 });
 it("rejects old responses, other conversations, expired windows and changed permissions",()=>{
  const cache=new ThreadWindowCache();const rev=cache.version("c");cache.invalidate("c");cache.save("c","x",rev,[older],{a:"1"},100);
  expect(cache.get("c","x",101)).toBeUndefined();
  cache.save("c","x",cache.version("c"),[msg("other","2026-12-30T12:00:00Z","wrong")],{},100);
  expect(cache.get("c","x",101)).toBeUndefined();
  cache.save("c","x",cache.version("c"),[older],{a:"1"},100);expect(cache.get("c","y",200)).toBeUndefined();
  cache.save("c","x",cache.version("c"),[older],{a:"1"},100);expect(cache.get("c","x",300101)).toBeUndefined();
 });
 it("merges only changed payloads using the ordered manifest, and discards a deleted row",()=>{
  const previous={messages:[older,recent],versions:{a:"1",b:"2"},dirty:true,at:100};
  const result=resolveThreadDelta("c",previous,{authorized:true,manifest:[{id:"d",version:"3"},{id:"a",version:"1"}],fresh:[newest]});
  expect(result.messages).toEqual([older,newest]);expect(result.removedIds).toEqual(["b"]);expect(result.versions).toEqual({d:"3",a:"1"});
 });
 it("does not accept unauthorized or incomplete delta responses",()=>{
  expect(()=>resolveThreadDelta("c",undefined,{authorized:false,manifest:[],fresh:[]})).toThrow(ThreadAccessError);
  expect(()=>resolveThreadDelta("c",undefined,{authorized:true,manifest:[{id:"b",version:"2"}],fresh:[]})).toThrow();
  expect(()=>resolveThreadDelta("c",undefined,{authorized:true,manifest:[{id:"b",version:"2"}],fresh:[msg("b","2026-12-30T12:00:00Z","other")]})).toThrow();
 });
});
