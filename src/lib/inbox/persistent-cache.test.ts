import {describe,expect,it} from "vitest";
import {missingCacheIds,reconcileCacheRows} from "./persistent-cache";
const id=(r:{id:string;text:string})=>r.id;
describe("authorized inbox cache",()=>{
 it("fetches only new and changed rows",()=>{const cached={versions:{a:"1",b:"1"},rows:[{id:"a",text:"old"},{id:"b",text:"same"}]};expect(missingCacheIds([{id:"a",version:"2"},{id:"b",version:"1"},{id:"c",version:"1"}],cached,id)).toEqual(["a","c"]);});
 it("drops reassigned contacts even when present in storage",()=>{const cached={versions:{a:"1",b:"1"},rows:[{id:"a",text:"private"},{id:"b",text:"allowed"}]};expect(reconcileCacheRows([{id:"b",version:"1"}],cached,[],id).rows).toEqual([{id:"b",text:"allowed"}]);});
 it("does not restore stale changed rows missing from server",()=>{const cached={versions:{a:"1"},rows:[{id:"a",text:"old"}]};expect(reconcileCacheRows([{id:"a",version:"2"}],cached,[],id).rows).toEqual([]);});
});
