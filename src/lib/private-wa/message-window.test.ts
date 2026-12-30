import {describe,it,expect} from "vitest";
import {mergePrivateMessageChanges as merge} from "./message-window";
const row=(id:string,sec:number,body=id)=>({message_id:id,sent_at:new Date(1000*sec).toISOString(),body});
describe("authorized private message window deltas",()=>{
 it("inserts new messages without losing older rows and respects the bound",()=>{
  expect(merge([row("a",1),row("b",2)],["c"],[row("c",3)],2)).toEqual([row("b",2),row("c",3)]);
 });
 it("replaces edits, removes inaccessible/deleted rows and ignores unrelated rows",()=>{
  expect(merge([row("a",1),row("b",2),row("c",3)],["b","c"],[row("b",2,"edited"),row("x",4)],10)).toEqual([row("a",1),row("b",2,"edited")]);
 });
 it("handles duplicate and out of order notifications",()=>{
  const old=[row("a",1),row("b",2)];
  expect(merge(old,["a","a"],[row("a",1)],10)).toBe(old);
  expect(merge(old,["z"],[row("z",0)],2)).toBe(old);
 });
 it("orders equal timestamps consistently",()=>{
  expect(merge([row("b",1)],["a"],[row("a",1)],3)).toEqual([row("a",1),row("b",1)]);
 });
});
