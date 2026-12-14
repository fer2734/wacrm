"use client";
// The cache is a performance hint, never an authorization source.
const DB="valle-inbox-cache-v1", STORE="snapshots", MAX_AGE=24*60*60*1000, MAX_ENTRIES=64;
type RecordValue<T>={key:string;at:number;value:T};
let opening:Promise<IDBDatabase|null>|null=null;
let epoch=0;
const memory=new Map<string,RecordValue<unknown>>();
function remember<T>(row:RecordValue<T>){memory.delete(row.key);memory.set(row.key,row);while(memory.size>MAX_ENTRIES){const oldest=memory.keys().next().value;if(oldest===undefined)break;memory.delete(oldest);}}
export const cacheGeneration=()=>epoch;
function database():Promise<IDBDatabase|null>{
 if(typeof indexedDB==="undefined")return Promise.resolve(null);
 if(!opening)opening=new Promise(resolve=>{try{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:"key"}).createIndex("at","at");};req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};req.onerror=()=>{opening=null;resolve(null);};req.onblocked=()=>{opening=null;resolve(null);};}catch{opening=null;resolve(null);}});
 return opening;
}
export function inboxCacheKey(...parts:string[]){return JSON.stringify(parts);}
export async function readInboxCache<T>(key:string):Promise<T|null>{
 const local=memory.get(key);if(local&&Date.now()-local.at<MAX_AGE)return local.value as T;
 const ticket=epoch;try{const db=await database();if(!db||ticket!==epoch)return null;
 return await new Promise<T|null>(resolve=>{const req=db.transaction(STORE,"readonly").objectStore(STORE).get(key);req.onsuccess=()=>{const row=req.result as RecordValue<T>|undefined;if(ticket===epoch&&row&&Date.now()-row.at<MAX_AGE){remember(row);resolve(row.value);}else resolve(null);};req.onerror=()=>resolve(null);});
 }catch{return null;}
}
export async function writeInboxCache<T>(key:string,value:T,ticket:number):Promise<void>{
 if(ticket!==epoch)return;remember({key,at:Date.now(),value});
 try{const db=await database();if(!db||ticket!==epoch)return;await new Promise<void>(resolve=>{const tx=db.transaction(STORE,"readwrite"),store=tx.objectStore(STORE);tx.oncomplete=tx.onerror=tx.onabort=()=>resolve();store.put({key,at:Date.now(),value});const count=store.count();count.onsuccess=()=>{let excess=Math.max(0,count.result-MAX_ENTRIES);const cursor=store.index("at").openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(!c)return;if(excess>0||Date.now()-Number(c.key)>MAX_AGE){c.delete();if(excess>0)excess--;c.continue();}};};});}catch{/* storage is optional */}
}
export async function clearInboxCache():Promise<void>{
 ++epoch;memory.clear();try{const db=await database();if(!db)return;await new Promise<void>(resolve=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).clear();tx.oncomplete=tx.onerror=tx.onabort=()=>resolve();});}catch{}
}
export type CacheVersion={id:string;version:string};
export type ListSnapshot<T>={versions:Record<string,string>;rows:T[]};
export function missingCacheIds<T>(manifest:CacheVersion[],cache:ListSnapshot<T>|null,idOf:(row:T)=>string):string[]{
 const rows=new Set(cache?.rows.map(idOf)??[]);return manifest.filter(m=>!rows.has(m.id)||cache?.versions[m.id]!==m.version).map(m=>m.id);
}
// A server-authorized manifest is the only source of membership and ordering.
// A missing/changed row that was not returned by the server is never restored.
export function reconcileCacheRows<T>(manifest:CacheVersion[],cache:ListSnapshot<T>|null,fresh:T[],idOf:(row:T)=>string):ListSnapshot<T>{
 const changed=new Map(fresh.map(r=>[idOf(r),r])),old=new Map((cache?.rows??[]).map(r=>[idOf(r),r]));const rows:T[]=[],versions:Record<string,string>=Object.create(null);
 for(const m of manifest){const next=changed.get(m.id)??(cache?.versions[m.id]===m.version?old.get(m.id):undefined);if(next===undefined)continue;rows.push(next);versions[m.id]=m.version;}
 return {rows,versions};
}
export async function readManifest<T>(page:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>):Promise<T[]>{
 const out:T[]=[];for(let i=0;;i+=500){const {data,error}=await page(i,i+499);if(error)throw Error(error.message);out.push(...(data??[]));if(!data||data.length<500)return out;}
}
