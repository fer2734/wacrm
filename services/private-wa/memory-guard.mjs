import fs from 'node:fs/promises';
import path from 'node:path';
const minute=60_000;
const kbPerMiB=1024;
function field(text,name){
 const match=new RegExp('^'+name+':\\s*(\\d+)','m').exec(text);
 return match?Number(match[1]):null;
}
// PSS counts shared resident pages proportionally; SwapPss does the same for
// swapped pages. Never use VSZ or sum RSS: Chromium shares many allocations.
export async function browserFootprints(rootPids,procRoot='/proc'){
 const result=new Map();
 if(!rootPids.length)return result;
 const children=new Map(),processes=new Set();
 const entries=await fs.readdir(procRoot);
 await Promise.all(entries.filter(x=>/^\d+$/.test(x)).map(async entry=>{
  try{
   const status=await fs.readFile(path.join(procRoot,entry,'status'),'utf8'),pid=Number(entry),ppid=field(status,'PPid');
   if(ppid===null)return;
   processes.add(pid);
   if(!children.has(ppid))children.set(ppid,[]);
   children.get(ppid).push(pid);
  }catch{}
 }));
 await Promise.all(rootPids.map(async root=>{
  if(!processes.has(root))return;
  let pss=0,swap=0;
  const stack=[root],visited=new Set();
  try{
   while(stack.length){
    const pid=stack.pop();
    if(visited.has(pid))continue;
    visited.add(pid);
    const roll=await fs.readFile(path.join(procRoot,String(pid),'smaps_rollup'),'utf8');
    const p=field(roll,'Pss'),s=field(roll,'SwapPss');
    // No reliable sample: skip this cycle rather than reconnect unnecessarily.
    if(p===null||s===null)return;
    pss+=p;swap+=s;
    stack.push(...(children.get(pid)||[]));
   }
   result.set(root,{residentMiB:pss/kbPerMiB,swapMiB:swap/kbPerMiB,totalMiB:(pss+swap)/kbPerMiB});
  }catch{}
 }));
 return result;
}
const pidOf=s=>s.client?.pupBrowser?.process?.()?.pid;
export function sessionIdle(s,now,hasPending=()=>false){
 const connectedAt=Date.parse(s.lastConnectedAt||'');
 return s.status==='connected'&&!s.closed&&!!s.expectedPhone&&!!pidOf(s)&&
  Number.isFinite(connectedAt)&&now-connectedAt>=20*minute&&
  Number.isFinite(Date.parse(s.lastHealthAt||''))&&now-Date.parse(s.lastHealthAt)<=45_000&&
  !s.reconnecting&&!s.connecting&&!s.bindingPending&&!s.syncing&&!s.syncError&&!s.recover&&
  !s.backfillRequested&&!hasPending(s)&&!s.eventPending&&!s.apiPending&&!s.mediaPending&&
  !s.botTickPending&&!s.healthPending&&!s.telemetryPending&&now-(s.lastActivityAt||0)>=minute;
}
// Only recycle one confirmed high-memory browser at a time. The callback
// uses the established non-logout reconnect path, preserving the profile.
export function createMemoryGuard({sample=browserFootprints,recycle,hasPending=()=>false,now=Date.now,
 limitMiB=1792,requiredSamples=3,sessionCooldownMs=6*60*minute,globalCooldownMs=30*minute}){
 const readings=new WeakMap(),lastRecycle=new WeakMap();
 let running=false,lastGlobal=-Infinity;
 return async function inspect(sessions){
  if(running)return false;
  running=true;
  try{
   const active=[...sessions].filter(s=>!s.closed);
   if(!active.length)return false;
   const captured=active.map(s=>({s,client:s.client,pid:pidOf(s)})).filter(x=>x.pid);
   const usage=await sample(captured.map(x=>x.pid));
   const t=now();
   const high=[];
   for(const {s,client,pid} of captured){
    const memory=usage.get(pid);
    const previous=readings.get(s);
    if(s.client!==client||s.status!=='connected'||!memory||memory.totalMiB<limitMiB){
     readings.delete(s);continue;
    }
    const count=previous?.pid===pid&&previous.client===client?previous.count+1:1;
    readings.set(s,{pid,client,count});
    if(count>=requiredSamples&&t-(lastRecycle.get(s)??-Infinity)>=sessionCooldownMs)high.push({s,client,memory});
   }
   if(t-lastGlobal<globalCooldownMs||active.some(s=>s.status!=='connected'||s.reconnecting||s.requiresLink))return false;
   high.sort((a,b)=>b.memory.totalMiB-a.memory.totalMiB);
   const next=high.find(({s,client})=>s.client===client&&sessionIdle(s,t,hasPending));
   if(!next)return false;
   lastGlobal=t;lastRecycle.set(next.s,t);readings.delete(next.s);
   await recycle(next.s,next.memory);
   return true;
  }finally{running=false;}
 };
}
