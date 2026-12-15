import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {markSharedChange,readSharedList,setSharedScope} from "./shared-list-cache";
type Row={id:string;value:number};
let data:Row[];
let full:ReturnType<typeof vi.fn<()=>Promise<Row[]>>>;
let delta:ReturnType<typeof vi.fn<(ids:string[])=>Promise<Row[]>>>;
const options=()=>({identity:"a:u",key:"all",table:"conversations",id:(r:Row)=>r.id,sort:(a:Row,b:Row)=>a.id.localeCompare(b.id),full,delta});
beforeEach(()=>{vi.stubGlobal("document",{visibilityState:"visible"});setSharedScope("a:u:agent",true);data=[{id:"1",value:1},{id:"2",value:2}];full=vi.fn(async()=>data.map(r=>({...r})));delta=vi.fn(async(ids:string[])=>data.filter(r=>ids.includes(r.id)).map(r=>({...r})));});
afterEach(()=>{setSharedScope("",false);vi.unstubAllGlobals();});
describe("authorized navigation snapshots",()=>{
 it("does not refetch a clean list on navigation",async()=>{await readSharedList(options());await readSharedList(options());expect(full).toHaveBeenCalledTimes(1);expect(delta).not.toHaveBeenCalled();});
 it("merges only changed IDs including inserts",async()=>{await readSharedList(options());data=[{id:"1",value:5},{id:"2",value:2},{id:"3",value:3}];markSharedChange({table:"conversation_row",rowId:"1"});markSharedChange({table:"conversation_row",rowId:"3"});expect(await readSharedList(options())).toEqual(data);expect(full).toHaveBeenCalledTimes(1);expect(delta).toHaveBeenCalledWith(["1","3"]);});
 it("revalidates after access revocation",async()=>{await readSharedList(options());data=data.slice(1);markSharedChange({table:"conversation_row",rowId:"1",revoked:true});expect(await readSharedList(options())).toEqual(data);expect(full).toHaveBeenCalledTimes(2);});
 it("does not reuse data after a user switch or disconnect",async()=>{await readSharedList(options());setSharedScope("a:v:agent",true);await readSharedList({...options(),identity:"a:v"});setSharedScope("a:v:agent",false);await readSharedList({...options(),identity:"a:v"});expect(full).toHaveBeenCalledTimes(3);});
});