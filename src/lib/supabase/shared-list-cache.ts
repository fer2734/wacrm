"use client";
// Small authorized list snapshots shared by route mounts. No customer data is
// written to disk. A disconnected or changed session cannot reuse a snapshot.
type Item={pending?:{revision:number;promise:Promise<unknown[]>};key:string;table:string;identity:string;linked?:string;rows:unknown[];dirty:Set<string>;full:boolean;revision:number;at:number};
type Change={table:string;rowId?:string;chatId?:string;linkedNumber?:string;revoked?:boolean;op?:string};
const lists=new Map<string,Item>();let active="",connected=false,generation=0;
const MAX=12,MAX_AGE=120000,MAX_DIRTY=100;
export function resetSharedLists(){generation++;lists.clear();}
export function setSharedScope(identity:string,ready:boolean){if(identity!==active||ready!==connected){resetSharedLists();active=identity;connected=ready;}}
export function markSharedChange(c:Change){
 if(c.table==="*"||c.table==="profiles"){resetSharedLists();return;}
 for(const item of lists.values()){
  let id:string|undefined,changed=false;
  if(item.table==="conversations"){
   if(c.table==="conversation_row"){id=c.rowId;changed=true;}
   else if(["contacts","contact_tags","tags"].includes(c.table))changed=true;
  }else if(item.table==="advisor_tasks"){if(c.table==="agenda_row"){id=c.rowId;changed=true;}}
  else if(item.table==="private_wa_chats"){if(c.table==="private_wa_inboxes"){changed=true;}else if(c.table==="private_wa_chats"&&(!c.linkedNumber||c.linkedNumber===item.linked)){id=c.chatId;changed=true;}}
  if(!changed)continue;
  item.revision++;
  if(c.revoked||!id){item.full=true;item.dirty.clear();}else if(!item.full)item.dirty.add(id);
 }
}
export function markSharedMutation(table:string){
 for(const item of lists.values())if(table==="*"||table===item.table||(item.table==="conversations"&&table==="contacts")||(item.table==="private_wa_chats"&&table==="private_wa_inboxes")){item.full=true;item.revision++;item.dirty.clear();}
}
type Options<T>={table:string;identity:string;key:string;linked?:string;id:(row:T)=>string;sort:(a:T,b:T)=>number;full:()=>Promise<T[]>;delta:(ids:string[])=>Promise<T[]>;signal?:AbortSignal};
function abort(signal?:AbortSignal){if(signal?.aborted)throw signal.reason??new DOMException("Aborted","AbortError");}
class SnapshotResetError extends Error { constructor(){super("Session changed");this.name="AbortError";} }
export async function readSharedList<T>(o:Options<T>):Promise<T[]>{
 const identity=active;
 try{return await readSnapshot(o);}catch(error){
  abort(o.signal);
  // Invalidation/reconnection is not a session switch. Retry from the
  // database under RLS, but never cross an account, user or role change.
  if(error instanceof SnapshotResetError&&identity===active&&active.startsWith(o.identity+":"))return readSnapshot(o);
  throw error;
 }
}
async function readSnapshot<T>(o:Options<T>):Promise<T[]>{
 const usable=connected&&active.startsWith(o.identity+":")&&document.visibilityState==="visible";
 if(!usable){
  const identity=active,epoch=generation;
  const rows=await o.full();abort(o.signal);
  if(identity!==active&&(identity||!active.startsWith(o.identity+":")))throw new SnapshotResetError();
  if(identity&&epoch!==generation)throw new SnapshotResetError();
  return rows;
 }
 const epoch=generation,key=JSON.stringify([active,o.table,o.key,o.linked]);
 let item=lists.get(key);
 if(!item){item={key,table:o.table,identity:o.identity,linked:o.linked,rows:[],dirty:new Set(),full:true,revision:0,at:0};lists.set(key,item);while(lists.size>MAX){const first=lists.keys().next().value;if(first===undefined)break;lists.delete(first);}}
 abort(o.signal);
 if(!item.full&&!item.dirty.size&&Date.now()-item.at<MAX_AGE)return (item.rows as T[]).slice();
 // Join only a read of the same authorized snapshot. The initiating view
 // owns its abort signal; a surviving view retries if that view unmounts.
 const flight=item.pending;
 if(flight&&flight.revision===item.revision){
  try{
   const rows=await flight.promise;
   abort(o.signal);
   if(epoch!==generation)throw new SnapshotResetError();
   return (rows as T[]).slice();
  }catch(error){
   abort(o.signal);
   if(epoch!==generation||!(error instanceof Error&&error.name==="AbortError"))throw error;
   return readSnapshot(o);
  }
 }
 const revision=item.revision,dirty=[...item.dirty];
 const promise=(async()=>{
 const full=item.full||Date.now()-item.at>=MAX_AGE||dirty.length>MAX_DIRTY;
 let rows:T[];
 if(full)rows=await o.full();
 else{const changed=await o.delta(dirty),ids=new Set(dirty);rows=[...(item.rows as T[]).filter(row=>!ids.has(o.id(row))),...changed];}
 abort(o.signal);
 if(generation!==epoch||!connected||!active.startsWith(o.identity+":"))throw new SnapshotResetError();
 rows.sort(o.sort);
 if(lists.get(key)===item&&item.revision===revision){item.rows=rows;item.full=false;item.dirty.clear();item.at=Date.now();}
 // A concurrent invalidation already recorded dirty rows or set full.
 // A late response must never invalidate a newer completed snapshot.
 return rows.slice();
 })();
 item.pending={revision,promise};
 try{return await promise;}finally{if(item.pending?.promise===promise)item.pending=undefined;}
}
