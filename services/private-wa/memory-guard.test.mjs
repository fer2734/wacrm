import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {browserFootprints,createMemoryGuard,sessionIdle} from './memory-guard.mjs';
const minute=60_000;
const time=Date.UTC(2026,0,1,12);
const make=(pid,t=time)=>({status:'connected',expectedPhone:'linked',client:{pupBrowser:{process:()=>({pid})}},lastConnectedAt:new Date(t-30*minute).toISOString(),lastHealthAt:new Date(t).toISOString()});
test('sums PSS and SwapPss only within each browser tree; skips incomplete samples',async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'wa-memory-'));
 try{
  for(const [pid,ppid,pss,swap] of [[1,0,20,0],[10,1,200,100],[11,10,400,50],[20,1,600,30],[21,20,0,0]]){
   const d=path.join(tmp,String(pid));await fs.mkdir(d);
   await fs.writeFile(path.join(d,'status'),'Name:\tchromium\nPPid:\t'+ppid+'\n');
   if(pid!==21)await fs.writeFile(path.join(d,'smaps_rollup'),'Pss: '+pss+' kB\nSwapPss: '+swap+' kB\n');
  }
  const result=await browserFootprints([10,20],tmp);
  assert.deepEqual(result.get(10),{residentMiB:600/1024,swapMiB:150/1024,totalMiB:750/1024});
  assert.equal(result.has(20),false);
 }finally{await fs.rm(tmp,{recursive:true,force:true});}
});
test('requires sustained high memory and recycles only the heaviest idle connected session',async()=>{
 const a=make(10),b=make(20),actions=[];
 const sample=async()=>new Map([[10,{totalMiB:1900}],[20,{totalMiB:2700}]]);
 const guard=createMemoryGuard({sample,recycle:async s=>actions.push(s),now:()=>time});
 assert.equal(await guard([a,b]),false);
 assert.equal(await guard([a,b]),false);
 assert.equal(await guard([a,b]),true);
 assert.deepEqual(actions,[b]);
 assert.equal(await guard([a,b]),false);
});
test('does not disconnect busy sessions, active sends, pending sync, or unlinked sessions',async()=>{
 const a=make(10),b=make(20),actions=[];
 let queued=true;
 const guard=createMemoryGuard({sample:async()=>new Map([[10,{totalMiB:2500}],[20,{totalMiB:1100}]]),recycle:async s=>actions.push(s),hasPending:s=>s===a&&queued,now:()=>time,requiredSamples:1});
 assert.equal(await guard([a,b]),false);
 queued=false;a.apiPending=1;assert.equal(await guard([a,b]),false);
 a.apiPending=0;a.eventPending=1;assert.equal(await guard([a,b]),false);
 a.eventPending=0;a.mediaPending=1;assert.equal(await guard([a,b]),false);
 a.mediaPending=0;b.status='reconnecting';assert.equal(await guard([a,b]),false);
 b.status='connected';a.lastActivityAt=time-10_000;assert.equal(await guard([a,b]),false);
 a.lastActivityAt=time-61_000;assert.equal(await guard([a,b]),true);
 assert.deepEqual(actions,[a]);
 assert.equal(sessionIdle({...a,expectedPhone:null},time),false);
});
test('low or unreadable samples reset streak; new browser PID does not inherit streak',async()=>{
 const s=make(10),actions=[];let current=1900,pid=10;
 const guard=createMemoryGuard({sample:async()=>current===null?new Map():new Map([[pid,{totalMiB:current}]]),recycle:async s=>actions.push(s),now:()=>time});
 await guard([s]);current=null;await guard([s]);current=1900;await guard([s]);await guard([s]);assert.equal(actions.length,0);
 pid=11;s.client=make(pid).client;await guard([s]);await guard([s]);assert.equal(actions.length,0);
 await guard([s]);assert.equal(actions.length,1);
});
