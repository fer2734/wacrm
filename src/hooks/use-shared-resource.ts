"use client";
import {useEffect,useState} from "react";
type Snapshot<T>={data:T|undefined;loading:boolean};
type Options<T>={key:string;load:(signal:AbortSignal)=>Promise<T>;events?:string[];tables?:string[];interval?:number;attach?:(refresh:()=>void)=>()=>void};
type Entry={subscribe:(fn:(value:Snapshot<unknown>)=>void)=>()=>void};
const entries=new Map<string,Entry>();
const empty:Snapshot<never>={data:undefined,loading:true};
// One active fetch, event listener and fallback timer per authorized resource,
// regardless of how many components mount it. Data is never written to disk.
function createEntry<T>(options:Options<T>):Entry{
 const listeners=new Set<(value:Snapshot<unknown>)=>void>(),controller=new AbortController();
 let snapshot:Snapshot<T>={data:undefined,loading:true},busy=false,dirty=false,failures=0,last=0,closed=false,revision=0;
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
  busy=true;dirty=false;last=Date.now();const started=revision;
  try{const data=await options.load(controller.signal);if(!closed&&started===revision){snapshot={data,loading:false};failures=0;publish();}}
  catch{if(!closed){snapshot={...snapshot,loading:false};failures++;publish();}}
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
  listeners.add(fn);fn(snapshot);if(listeners.size===1)refresh();
  return()=>{listeners.delete(fn);if(listeners.size)return;
   closed=true;controller.abort();if(timer)clearTimeout(timer);window.clearInterval(interval);
   for(const event of events)window.removeEventListener(event,refresh);
   document.removeEventListener("visibilitychange",refresh);window.removeEventListener("wacrm:cache-change",change);detach?.();entries.delete(options.key);
  };
 }};
}
export function useSharedResource<T>(options:Options<T>):Snapshot<T>{
 const [state,setState]=useState<{key:string;value:Snapshot<T>}|null>(null);
 const {key,load,interval,attach}=options;
 const events=(options.events??[]).join(","),tables=(options.tables??[]).join(",");
 useEffect(()=>{
  if(!key)return;
  let entry=entries.get(key);
  if(!entry){entry=createEntry({key,load,interval,attach,events:events?events.split(","):[],tables:tables?tables.split(","):[]});entries.set(key,entry);}
  return entry.subscribe(value=>setState({key,value:value as Snapshot<T>}));
 },[key,load,interval,attach,events,tables]);
 return state?.key===key?state.value:empty;
}
