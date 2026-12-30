"use client";
import {useEffect,useState} from "react";
import {navigationResourceStamp} from "@/lib/supabase/navigation-cache";
type Snapshot<T>={data:T|undefined;loading:boolean;error?:unknown};
type Options<T>={key:string;load:(signal:AbortSignal)=>Promise<T>;events?:string[];tables?:string[];interval?:number;retain?:boolean;refreshAfterMs?:number;attach?:(refresh:()=>void)=>()=>void};
type Entry={subscribe:(fn:(value:Snapshot<unknown>)=>void)=>()=>void};
const entries=new Map<string,Entry>();
const empty:Snapshot<never>={data:undefined,loading:true};
// Short-lived, permission-scoped memory only. A disconnected/changed session
// cannot read an old snapshot. Inactive entries never poll.
type Retained={value:Snapshot<unknown>;stamp:string;at:number};
const retained=new Map<string,Retained>();
const RETAIN_MAX=80, RETAIN_MS=300000;
function peekRetained<T>(options:Options<T>):Retained|undefined{
 if(!options.retain)return;
 const row=retained.get(options.key),stamp=navigationResourceStamp(options.tables??[]);
 return row&&stamp&&row.stamp===stamp&&Date.now()-row.at<RETAIN_MS?row:undefined;
}
function getRetained<T>(options:Options<T>):Snapshot<T>|undefined{
 const row=peekRetained(options);
 if(!row){retained.delete(options.key);return;}
 retained.delete(options.key);retained.set(options.key,row);
 return row.value as Snapshot<T>;
}
function saveRetained<T>(options:Options<T>,snapshot:Snapshot<T>,stamp:string|null){
 if(!options.retain||!stamp||stamp!==navigationResourceStamp(options.tables??[])||snapshot.data===undefined)return;
 retained.delete(options.key);retained.set(options.key,{value:snapshot,stamp,at:Date.now()});
 while(retained.size>RETAIN_MAX){const first=retained.keys().next().value;if(first===undefined)break;retained.delete(first);}
}
// One active fetch, event listener and fallback timer per authorized resource,
// regardless of how many components mount it. Data is never written to disk.
function createEntry<T>(options:Options<T>):Entry{
 const listeners=new Set<(value:Snapshot<unknown>)=>void>(),controller=new AbortController();
 let snapshot:Snapshot<T>=getRetained(options)??{data:undefined,loading:true},busy=false,dirty=false,failures=0,last=0,closed=false,revision=0;
 let timer:ReturnType<typeof setTimeout>|undefined;
 const publish=()=>{for(const fn of listeners)fn(snapshot);};
 const delay=()=>Math.min(60000,failures?2000*2**Math.min(failures-1,5):250);
 const refresh=()=>{
  if(closed||document.visibilityState!=="visible")return;
  dirty=true;if(busy||timer)return;
  timer=setTimeout(()=>{timer=undefined;void run();},Math.max(delay(),500-(Date.now()-last)));
 };
 const run=async()=>{
  if(closed||busy||document.visibilityState!=="visible")return;
  busy=true;dirty=false;last=Date.now();const started=revision,stamp=navigationResourceStamp(options.tables??[]);
  try{const data=await options.load(controller.signal);if(!closed&&started===revision){snapshot={data,loading:false};failures=0;saveRetained(options,snapshot,stamp);publish();}}
  catch(error){if(!closed&&started===revision){const e=error as {status?:number;code?:string};const denied=e?.status===401||e?.status===403||e?.code==="42501";if(denied)retained.delete(options.key);snapshot={data:denied?undefined:snapshot.data,loading:false,error};failures++;publish();}}
  finally{busy=false;if(!closed&&dirty)refresh();}
 };
 const change=(event:Event)=>{
  const detail=(event as CustomEvent).detail;
  if(detail?.table==="profiles"||detail?.revoked){revision++;snapshot={data:undefined,loading:true};publish();refresh();return;}
  if(detail?.table==="*"||options.tables?.includes(detail?.table))refresh();
 };
 const poll=()=>{if(!busy)refresh();};
 const interval=window.setInterval(poll,options.interval??120000);
 const events=[...new Set(["online",...(options.events??[])])];
 for(const event of events)window.addEventListener(event,refresh);
 document.addEventListener("visibilitychange",refresh);
 window.addEventListener("wacrm:cache-change",change);
 const detach=options.attach?.(refresh);
 return{subscribe(fn){
  listeners.add(fn);fn(snapshot);if(listeners.size===1&&(snapshot.data===undefined||(options.refreshAfterMs!==undefined&&Date.now()-(peekRetained(options)?.at??0)>=options.refreshAfterMs)))refresh();
  return()=>{listeners.delete(fn);if(listeners.size)return;
   closed=true;controller.abort();if(timer)clearTimeout(timer);window.clearInterval(interval);
   for(const event of events)window.removeEventListener(event,refresh);
   document.removeEventListener("visibilitychange",refresh);window.removeEventListener("wacrm:cache-change",change);detach?.();entries.delete(options.key);
  };
 }};
}
export function useSharedResource<T>(options:Options<T>):Snapshot<T>{
 const [state,setState]=useState<{key:string;value:Snapshot<T>}|null>(null);
 const {key,load,interval,attach,retain,refreshAfterMs}=options;
 const events=(options.events??[]).join(","),tables=(options.tables??[]).join(",");
 useEffect(()=>{
  if(!key)return;
  let entry=entries.get(key);
  if(!entry){entry=createEntry({key,load,interval,attach,retain,refreshAfterMs,events:events?events.split(","):[],tables:tables?tables.split(","):[]});entries.set(key,entry);}
  return entry.subscribe(value=>setState({key,value:value as Snapshot<T>}));
 },[key,load,interval,attach,retain,refreshAfterMs,events,tables]);
 return state?.key===key?state.value:((peekRetained(options)?.value as Snapshot<T>|undefined)??empty);
}
