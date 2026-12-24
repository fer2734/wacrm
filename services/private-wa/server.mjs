import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import QRCode from 'qrcode';
import WA from 'whatsapp-web.js';
import {createMediaCache} from './media-cache.mjs';
import {createPrivateBot} from './commercial-runner.mjs';
import {createSyncQueue} from './sync-queue.mjs';
import {createCallbackQueue} from './callback-queue.mjs';
import {createMemoryGuard} from './memory-guard.mjs';
const {Client,LocalAuth,MessageMedia}=WA;
// Keep the profile on unexpected library logout; explicit user logout remains supported.
class PersistentLocalAuth extends LocalAuth {
 async logout(){if(this.explicitLogout)await super.logout();}
}
const dir=process.env.DATA_DIR||'/data', secret=process.env.GATEWAY_TOKEN||'', callbackSecret=process.env.LEAD_CALLBACK_SECRET||'';
const callbackURL=new URL('/api/private-wa/sync',process.env.LEAD_CALLBACK_URL);
if(secret.length<32||callbackSecret.length<32)throw Error('Missing private gateway secrets');
const mediaCache=createMediaCache(path.join(dir,'media-archive'));
const sessions=new Map(),uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validChat=id=>typeof id==='string'&&/^[0-9-]+@(c\.us|lid|g\.us)$/.test(id);
const folder=(account,user,inbox)=>inbox===user?path.join(dir,'web-inbox',account,user):path.join(dir,'web-inbox',account,user,'inboxes',inbox);
const key=(account,user,inbox)=>account+':'+user+':'+inbox;
const slotFolder=s=>folder(s.account,s.user,s.inbox);
const authFolder=s=>s.authDir?path.join(slotFolder(s),s.authDir):slotFolder(s);
async function saveSession(s){await fs.mkdir(slotFolder(s),{recursive:true,mode:0o700});const file=path.join(slotFolder(s),'session.json'),tmp=file+'.'+crypto.randomUUID()+'.tmp';await fs.writeFile(tmp,JSON.stringify({account:s.account,user:s.user,inbox:s.inbox,authDir:s.authDir,expectedPhone:s.expectedPhone,pairPhone:s.pairPhone}),{mode:0o600});await fs.rename(tmp,file);}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function bounded(work,ms,label){
 let timer;return Promise.race([Promise.resolve().then(work),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timeout')),ms);})]).finally(()=>clearTimeout(timer));
}
// Never start two Chromium instances against the same persistent profile.
// If Chromium cannot close, let Docker restart this worker with its mounted volume intact.
async function destroyClient(client){
 if(!client)return;
 try{await bounded(()=>client.destroy(),15000,'browser close');}
 catch(e){
  const proc=client.pupBrowser?.process?.();
  if(proc&&proc.exitCode===null&&proc.signalCode===null){try{proc.kill('SIGKILL');}catch{}}
  console.error('[private-wa] browser close stalled; restarting worker to preserve profile');
  process.exit(1);
 }
}
async function savedSlot(account,user,inbox){
 try{
  const saved=JSON.parse(await fs.readFile(path.join(folder(account,user,inbox),'session.json'),'utf8'));
  if(saved.account!==account||saved.user!==user||saved.inbox!==inbox||!/^\d{8,18}$/.test(saved.expectedPhone||'')||(saved.authDir&&!/^attempt-[a-f0-9-]{36}$/i.test(saved.authDir)))return null;
  return saved;
 }catch(e){if(e.code!=='ENOENT')console.warn('[private-wa] restore marker unreadable',inbox);return null;}
}
const startingSlots=new Map();
let supervisorAt=Date.now();
function recordHealth(s){
 const snapshot={status:s.status,requiresLink:!!s.requiresLink,attempts:s.failures||0,lastHealthAt:s.lastHealthAt||null,lastConnectedAt:s.lastConnectedAt||null,diagnostic:s.failureKind||null,at:new Date().toISOString()};
 // No authentication information or message content in diagnostics.
 s.healthWrite=(s.healthWrite||Promise.resolve()).catch(()=>{}).then(async()=>{
  await fs.mkdir(slotFolder(s),{recursive:true,mode:0o700});
  const target=path.join(slotFolder(s),'health.json'),tmp=target+'.tmp';
  await fs.writeFile(tmp,JSON.stringify(snapshot),{mode:0o600});await fs.rename(tmp,target);
 }).catch(()=>{});
}

const internalKinds=new Set(["e2e_notification","notification_template","notification","gp2","protocol","revoked","ciphertext","call_log","unknown","pinned_message","message_history_notice","biz_content_placeholder","group-history"]);
const human=m=>!!m&&!internalKinds.has(m.type);
const date=t=>new Date(Number(t)*1000).toISOString();
const idOf=o=>o?._serialized||o?.id?._serialized||'';
function msg(m){return {message_id:idOf(m.id),body:m.body||'',kind:m.type||'chat',from_me:!!m.fromMe,has_media:!!m.hasMedia,sent_at:date(m.timestamp)};}
const callbackQueue=createCallbackQueue();
async function callback(s,payload,background=false){
 return callbackQueue.run(async()=>{
 if(!s.phone||s.closed)throw Error('Session unavailable');
 const raw=JSON.stringify({...payload,accountId:s.account,userId:s.user,inboxId:s.inbox,linkedNumber:s.phone});
 const result=await fetch(callbackURL,{method:'POST',headers:{'content-type':'application/json','x-valle-signature':crypto.createHmac('sha256',callbackSecret).update(raw).digest('hex')},body:raw,signal:AbortSignal.timeout(25000)});
 if(!result.ok)throw Error('Private sync '+result.status);
 return result.json();
 },background||['health','cursors','bot-list'].includes(payload.action));
}
function noteDate(value){
 if(value===null||value===undefined||value==='')return null;
 const n=Number(value);
 if(!Number.isFinite(n)||n<=0)return null;
 const d=new Date(n<1e12?n*1000:n);
 return Number.isFinite(d.getTime())&&d.getUTCFullYear()>=2009&&d.getTime()<=Date.now()+86400000?d.toISOString():null;
}
async function noteMetadata(chat){
 if(chat.isGroup||chat.isChannel||typeof chat.getCustomerNote!=='function')return null;
 const note=await bounded(()=>chat.getCustomerNote(),3500,'customer note');
 // Unsupported accounts and absent notes both return null. Never erase the last known note.
 if(!note||typeof note.content!=='string'||!note.content.trim())return null;
 return {wa_note:note.content.slice(0,10000),wa_note_id:String(note.id||'').slice(0,250),wa_note_created_at:noteDate(note.createdAt),wa_note_modified_at:noteDate(note.modifiedAt)};
}
async function refreshCustomerNotes(s,chats){
 if(s.closed||s.status!=='connected')return;
 const now=Date.now();
 if(!s.noteScanIds?.length){
  if(s.noteScanAt&&now-s.noteScanAt<30*60000)return;
  s.noteScanAt=now;
  s.noteScanIds=chats.filter(c=>!c.isGroup&&!c.isChannel&&!c.isLocked).map(c=>idOf(c.id)).filter(validChat);
 }
 const byId=new Map(chats.map(c=>[idOf(c.id),c]));
 const fingerprint=s.noteFingerprint??=new Map();
 // One bounded slice per ordinary reconciliation, no message history downloads.
 for(let i=0;i<50&&s.noteScanIds.length;i++){
  if(s.closed||s.status!=='connected')break;
  const id=s.noteScanIds.shift(),chat=byId.get(id);
  if(!chat)continue;
  try{
   const note=await noteMetadata(chat);
   if(!note)continue;
   const hash=crypto.createHash('sha256').update(JSON.stringify(note)).digest('hex');
   if(fingerprint.get(id)===hash)continue;
   await callback(s,{action:'batch',chat:{chat_id:id,...note},messages:[]},true);
   fingerprint.set(id,hash);
  }catch{
   // Do not interrupt messaging on an unavailable feature or browser timeout.
   s.noteScanIds.push(id);
   break;
  }
 }
}
async function metadata(s,chat,extra=false){
 const id=idOf(chat.id),out={chat_id:id,name:chat.name||'',archived:!!chat.archived,unread_count:chat.unreadCount||0};
 if(id.endsWith('@c.us'))out.phone=id.split('@')[0];
 if(extra&&!chat.isGroup){
  try{const contact=await chat.getContact();if(id.endsWith("@c.us")&&contact?.number&&/^\d{8,18}$/.test(contact.number))out.phone=contact.number;if(!out.name)out.name=contact.name||contact.pushname||'';}catch{}
  if(id.endsWith("@lid")){try{const [mapped]=await s.client.getContactLidAndPhone([id]);const pn=String(mapped?.pn||"").split("@")[0];if(/^\d{8,18}$/.test(pn))out.phone=pn;}catch{}}
  try{out.labels=(await chat.getLabels()).map(l=>({id:String(l.id),name:l.name,color:l.hexColor||l.color}));}catch{}
  try{const note=await noteMetadata(chat);if(note)Object.assign(out,note);}catch{}
 }
 return out;
}
const mediaScope=s=>({account:s.account,user:s.user,inbox:s.inbox,phone:s.phone});
function archiveRecentMedia(s,chatId,messages){
 // Bounded independent queue: media download failures cannot interrupt text sync.
 for(const m of messages){
  if(!m.hasMedia||!idOf(m.id)||(s.mediaPending||0)>=12)continue;
  s.mediaPending=(s.mediaPending||0)+1;
  s.mediaQueue=(s.mediaQueue||Promise.resolve()).then(async()=>{
   if(s.closed||s.status!=='connected')return;
   const scope=mediaScope(s),id=idOf(m.id);
   if(await mediaCache.get(scope,chatId,id))return;
   const media=await m.downloadMedia();
   if(media?.data&&media.data.length<=27_000_000)await mediaCache.put(scope,chatId,id,media.mimetype,Buffer.from(media.data,'base64'));
  }).catch(()=>{}).finally(()=>{s.mediaPending--;});
 }
}
async function write(s,chat,messages=[],cursor=null,extra=false,background=false){
 const c=await metadata(s,chat,extra);
 if(!validChat(c.chat_id))return;
 const rows=messages.filter(m=>human(m)&&m.id&&m.timestamp).map(msg).filter(m=>m.message_id);
 for(let i=0;i<rows.length;i+=50)await callback(s,{action:'batch',chat:c,messages:rows.slice(i,i+50),...(cursor&&i+50>=rows.length?{cursor}:{})},background);
 if(!rows.length)await callback(s,{action:'batch',chat:c,messages:[],...(cursor?{cursor}: {})},background);
 archiveRecentMedia(s,c.chat_id,messages.filter(human).slice(-12));
}
async function cursors(s){
 const map=new Map();
 for(let offset=0;offset<100000;offset+=500){
 const {rows}=await callback(s,{action:'cursors',offset});
 for(const row of rows||[])map.set(row.chat_id,row);
 if(!rows||rows.length<500)break;
 }
 return map;
}
const syncQueue=createSyncQueue(syncNow);
function sync(s,backfill=false){
 if(s.status!=='connected'||s.closed)return;
 if(s.syncing){if(backfill)s.backfillRequested=true;return;}
 syncQueue.enqueue(s,backfill);
}
async function syncNow(s,backfill=false){
 if(s.status!=='connected'||s.closed)return;
 s.syncing=true;s.syncError=false;if(backfill)s.historyLimited=false;
 try{
  const known=await cursors(s);
  const chats=(await s.client.getChats()).filter(c=>validChat(idOf(c.id))&&!c.isLocked);
  // First import is bounded. Subsequent imports walk back only to the saved checkpoint.
  for(const chat of chats){
   if(s.closed||s.status!=='connected')break;
   const old=known.get(idOf(chat.id)),last=chat.lastMessage,lastId=idOf(last?.id);
   if(!backfill&&old?.sync_cursor&&lastId===old.sync_cursor){if(s.recover)await write(s,chat,[],null,true,true);if((chat.unreadCount>0||s.recover)&&last&&!last.fromMe){const recent=(await chat.fetchMessages({limit:10})).filter(human);if(recent.length){await queueRecovery(s,chat,recent.some(m=>m.fromMe)?recent.at(-1):recent[0]);}}continue;}
   let limit=backfill?2500:old?.sync_cursor?30:250,messages=await chat.fetchMessages({limit});
   while(!backfill&&old?.sync_cursor&&!messages.some(m=>idOf(m.id)===old.sync_cursor)&&messages.length>=limit&&limit<1000){
    limit=Math.min(limit*2,1000);messages=await chat.fetchMessages({limit});
   }
   const idx=old?.sync_cursor?messages.findIndex(m=>idOf(m.id)===old.sync_cursor):-1;
   // With a missing checkpoint, store the available recent interval (deduped in DB).
   const fresh=backfill?messages:idx>=0?messages.slice(idx+1):messages;
   if((backfill||!old?.sync_cursor||idx<0)&&messages.length>=limit)s.historyLimited=true;
   const tail=messages.at(-1);
   await write(s,chat,fresh,tail?{id:idOf(tail.id),at:date(tail.timestamp)}:null,true,true);
   if(!backfill&&(chat.unreadCount>0||s.recover||fresh.some(m=>human(m)&&!m.fromMe))){const recent=messages.filter(human);if(recent.length){await queueRecovery(s,chat,recent.some(m=>m.fromMe)?recent.at(-1):recent[0]);}}
  }
  if(s.status==='connected'){s.recover=false;s.lastSyncAt=new Date().toISOString();await refreshCustomerNotes(s,chats);s.syncFailures=0;s.syncRetryAt=0;}
 }catch{ s.syncError=true;s.recover=true;s.syncFailures=(s.syncFailures||0)+1;s.syncRetryAt=Date.now()+Math.min(300000,15000*2**Math.min(s.syncFailures,5));console.error('[private-wa] sync failed',s.inbox); }finally{s.syncing=false;if(s.backfillRequested&&!s.closed){s.backfillRequested=false;void sync(s,true);}}
}
const bot=createPrivateBot({callback,write,idOf});
async function queueRecovery(s,chat,m){
 if(s.closed||s.status!=='connected'||!human(m)||m.fromMe||Date.now()-Number(m.timestamp)*1000>7*86400000)return;
 const job=s.events.then(()=>bot.handle(s,chat,m,{recovery:true}));s.events=job.catch(()=>{});await job;
}
function queueEvent(s,m){
 if(s.closed||!human(m))return;
 s.lastActivityAt=Date.now();s.eventPending=(s.eventPending||0)+1;
 s.events=s.events.then(async()=>{
 if(s.closed||s.status!=='connected'){s.recover=true;return;}
 const chat=await m.getChat();if(chat.isLocked||!validChat(idOf(chat.id)))return;
 await write(s,chat,[m],null,!m.fromMe&&idOf(chat.id).endsWith('@lid'));
 try{await bot.handle(s,chat,m);}catch(e){s.recover=true;console.error('[private-wa-bot] event failed');}
 }).catch(()=>{s.syncError=true;s.recover=true;}).finally(()=>{s.eventPending--;s.lastActivityAt=Date.now();});
}
// Only clear Chromium's orphaned singleton locks, never the authentication data.
async function clearOrphanedLock(s){
 const profile=path.join(authFolder(s),'session'),lock=path.join(profile,'SingletonLock');
 let target;try{target=await fs.readlink(lock);}catch{return;}
 const match=/^(.+)-(\d+)$/.exec(target);if(!match)return;
 if(match[1]===os.hostname()){
  try{process.kill(Number(match[2]),0);return;}catch(e){if(e.code!=='ESRCH')return;}
 }
 // The service has one replica and stop-first deployment; different container hosts are stale.
 for(const name of ['SingletonLock','SingletonSocket','SingletonCookie']){
  const file=path.join(profile,name);try{if((await fs.lstat(file)).isSymbolicLink())await fs.unlink(file);}catch(e){if(e.code!=='ENOENT')throw e;}
 }
}
function failureKind(e){
 const m=String(e?.message||e||'');
 if(/Singleton|profile.*in use|user data directory/i.test(m))return 'profile_locked';
 if(/timeout|timed out/i.test(m))return 'timeout';
 if(/net::|navigation/i.test(m))return 'navigation';
 if(/Target closed|browser.*disconnect/i.test(m))return 'browser_closed';
 if(/launch|chrome|chromium/i.test(m))return 'browser_launch';
 return 'initialization';
}
async function connect(s){
 if(s.client||s.closed||s.connecting||s.reconnecting)return;
 s.connecting=true;
 s.status=s.expectedPhone&&!s.pairPhone?'reconnecting':'starting';s.qr=null;s.code=null;s.error=null;s.startedAt=Date.now();
 try{await clearOrphanedLock(s);}catch(e){console.warn('[private-wa] orphan lock check',s.inbox,failureKind(e));}
 s.connecting=false;
 if(s.closed||s.client)return;
 const authStrategy=new PersistentLocalAuth({dataPath:authFolder(s)});
 const client=new Client({authStrategy,puppeteer:{protocolTimeout:45000,executablePath:process.env.PUPPETEER_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,timeout:60000,args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage']},...(s.pairPhone?{pairWithPhoneNumber:{phoneNumber:s.pairPhone,showNotification:true,intervalMs:180000}}:{})});
 s.client=client;
 const alive=()=>!s.closed&&s.client===client;
 client.on('authenticated',()=>{if(alive()){s.status=s.expectedPhone?'reconnecting':'starting';s.qr=null;s.code=null;s.startedAt=Date.now();}});
 client.on('qr',async qr=>{if(s.closed||s.client!==client||s.pairPhone||s.status==='connected'||s.status==='binding'||typeof qr!=='string'||!qr)return;const seq=(s.qrSeq||0)+1;s.qrSeq=seq;try{const image=await QRCode.toDataURL(qr,{width:320,margin:4});if(s.closed||s.client!==client||s.pairPhone||s.qrSeq!==seq||s.status==='connected'||s.status==='binding')return;s.status='pairing';s.qr=image;s.error=null;s.requiresLink=true;if(s.expectedPhone)s.failureKind='pairing_required';recordHealth(s);}catch{if(!s.closed&&s.client===client)s.error='No se pudo generar el QR. Intentá nuevamente o usá el código de vinculación.';}});
 client.on('code',code=>{if(s.closed||s.client!==client||!s.pairPhone)return;s.status='pairing';s.code=code;s.qr=null;s.requiresLink=true;});
 client.on('ready',async()=>{
  if(s.closed||s.client!==client)return;
  const wid=client.info?.wid;let phone=String(wid?.user||'');
  if(wid?.server==='lid'){try{const [mapped]=await client.getContactLidAndPhone([idOf(wid)]);phone=String(mapped?.pn||'').split('@')[0];}catch{phone='';}}
  if(s.closed||s.client!==client)return;s.phone=phone.replace(/\D/g,'');
  if(!/^\d{8,18}$/.test(s.phone)){s.error='No se pudo identificar el número. Reconectando.';void reconnect(s,false);return;}
  if(s.expectedPhone&&s.expectedPhone!==s.phone){s.status='error';s.requiresLink=true;s.error='El número vinculado no corresponde a esta bandeja. Usá su número original o creá otra.';s.qr=null;s.code=null;s.client=null;try{await client.destroy();}catch{}return;}
  s.status='binding';s.qr=null;s.code=null;
  try{await bindReady(s,client);}catch(e){console.error('[private-wa] binding retry scheduled',String(e?.message||'error'));}
 });
 client.on('message_create',m=>queueEvent(s,m));
 client.on('disconnected',reason=>{if(s.client!==client||s.closed)return;s.failureKind=reason==='LOGOUT'?'wa_logout':'wa_disconnected';void reconnect(s,reason==='LOGOUT'&&(!s.expectedPhone||s.logoutProbe===true));if(reason==='LOGOUT')s.logoutProbe=true;});
 client.on('auth_failure',()=>{if(s.client===client&&!s.closed){s.failureKind='auth_failure';void reconnect(s,false);}});
 s.initializing=client.initialize().then(async()=>{if(s.closed||s.client!==client){try{await client.destroy();}catch{}}}).catch(e=>{if(s.client===client&&!s.closed){s.failureKind=failureKind(e);console.warn('[private-wa] initialize failed',s.inbox,s.failureKind);void reconnect(s,false);}});
}
async function bindReady(s,client){
 if(s.bindingPending||s.closed||s.client!==client)return;
 s.bindingPending=true;
 try{
  await callback(s,{action:'connected'});
  if(s.closed||s.client!==client)return;
  s.expectedPhone=s.phone;s.pairPhone=null;
  await saveSession(s);
  if(s.closed||s.client!==client)return;
  s.logoutProbe=false;s.status='connected';s.qr=null;s.code=null;s.error=null;s.failures=0;s.failureKind=null;s.requiresLink=false;s.lastConnectedAt=new Date().toISOString();s.lastHealthAt=s.lastConnectedAt;s.healthFailures=0;
  console.info('[private-wa] connected',s.inbox);recordHealth(s);
  void sync(s);
 }catch(e){
  if(!s.closed&&s.client===client){s.status='binding';s.error='WhatsApp autenticado; reintentando asociación con el CRM.';}
  throw e;
 }finally{s.bindingPending=false;}
}
async function reconnect(s,loggedOut){
 if(s.reconnecting||s.closed)return;s.reconnecting=true;s.reconnectAt=Date.now();
 const c=s.client;s.client=null;s.qr=null;s.code=null;s.status=loggedOut?'requires_link':'reconnecting';s.requiresLink=loggedOut;s.recover=!!s.expectedPhone;s.error=loggedOut?'WhatsApp revocó la sesión. Volvé a vincular el teléfono.':'Conexión interrumpida. Reconectando automáticamente.';console.warn('[private-wa] disconnected',s.inbox,loggedOut?'logout':'retry');
 recordHealth(s);await destroyClient(c);
 s.reconnecting=false;
 if(!loggedOut&&!s.closed){s.failures=(s.failures||0)+1;clearTimeout(s.timer);s.timer=setTimeout(()=>{s.timer=null;void connect(s);},Math.min(60000,4000*2**Math.min(s.failures-1,4)));}
}
async function stop(s,logout=false){
 if(!s)return;
 s.closed=true;clearTimeout(s.timer);const client=s.client;s.client=null;s.qr=null;s.code=null;
 if(client){if(logout&&s.status==='connected'){try{client.authStrategy.explicitLogout=true;await bounded(()=>client.logout(),15000,'logout');}catch{await destroyClient(client);}}else await destroyClient(client);}
}
async function start(account,user,inbox,pairPhone,expectedPhone,restore=null){
 const k=key(account,user,inbox);
 if(startingSlots.has(k))return startingSlots.get(k);
 const job=startSlot(account,user,inbox,pairPhone,expectedPhone,restore).finally(()=>startingSlots.delete(k));
 startingSlots.set(k,job);return job;
}
async function startSlot(account,user,inbox,pairPhone,expectedPhone,restore=null){
 const k=key(account,user,inbox),old=sessions.get(k);
 if(old?.status==='connected'||old?.status==='binding')return old;
 if(old&&old.pairPhone===(pairPhone||null)&&['starting','pairing'].includes(old.status))return old;
 if(old&&!pairPhone&&old.expectedPhone&&!old.requiresLink){if(!old.reconnecting&&!old.client&&!old.connecting&&!old.timer){void connect(old);}return old;}
 // A status/start request must never discard a recoverable stored profile.
 if(!pairPhone&&!restore){restore=await savedSlot(account,user,inbox);if(restore&&expectedPhone&&restore.expectedPhone!==expectedPhone)throw Error('Stored account mismatch');}
 if(old){await stop(old);}
 if(restore)expectedPhone=restore.expectedPhone;
 const s={account,user,inbox,status:'starting',client:null,qr:null,code:null,phone:null,closed:false,pairPhone:pairPhone||null,expectedPhone:expectedPhone||null,authDir:restore?restore.authDir||null:'attempt-'+crypto.randomUUID(),events:Promise.resolve(),syncing:false,recover:!!restore};
 sessions.set(k,s);
 // Keep the last established restore marker until a replacement is authenticated.
 if(s.closed||sessions.get(k)!==s)return s;
 await connect(s);
 return s;
}
function response(res,status,payload){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(payload));}
function auth(req){const a=Buffer.from((req.headers.authorization||'').replace(/^Bearer\s+/i,'')),b=Buffer.from(secret);return a.length===b.length&&crypto.timingSafeEqual(a,b);}
async function read(req){const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>23_000_000)throw Error('Payload too large');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString()||'{}');}
const state=s=>({lastHealthAt:s?.lastHealthAt||null,status:s?.status||'not_connected',requiresLink:!!s?.requiresLink,attempts:s?.failures||0,diagnostic:s?.failureKind||null,lastConnectedAt:s?.lastConnectedAt||null,error:s?.error||null,pairPhone:s?.pairPhone||null,qr:s?.qr||null,code:s?.code||null,phone:s?.phone||null,syncing:!!s?.syncing,syncError:!!s?.syncError,historyLimited:!!s?.historyLimited});
http.createServer(async(req,res)=>{
 if(req.url==='/health'){
  const now=Date.now(),all=[...sessions.values()].filter(s=>!s.closed);
  const stuck=all.filter(s=>(s.reconnecting&&now-(s.reconnectAt||now)>45000)||(s.status==='connected'&&now-Date.parse(s.lastHealthAt||0)>90000));
  const ok=now-supervisorAt<60000&&!stuck.length;
  return response(res,ok?200:503,{ok,sessions:all.length,connected:all.filter(s=>s.status==='connected').length,recovering:all.filter(s=>['starting','reconnecting','binding'].includes(s.status)).length,requiresLink:all.filter(s=>s.requiresLink).length,stuck:stuck.length});
 }
 if(!auth(req))return response(res,401,{error:'Unauthorized'});
 let activeSession;
 try{
 const url=new URL(req.url,'http://localhost'),m=url.pathname.match(/^\/session\/([a-f0-9-]{36})\/([a-f0-9-]{36})\/(start|status|pair|logout|send|new-chat|media|archive|read|sync)$/i),account=req.headers['x-account-id'];
 if(!m||!uuid.test(m[1])||!uuid.test(m[2])||!uuid.test(account||''))return response(res,404,{error:'Not found'});
 const [,user,inbox,action]=m,k=key(account,user,inbox);let s=sessions.get(k);
 if(action==='status'&&req.method==='GET')return response(res,200,state(s));
 if(req.method!=='POST')return response(res,405,{error:'Method not allowed'});
 const body=await read(req);
 if(body.accountId!==account||body.userId!==user||body.inboxId!==inbox)return response(res,403,{error:'Wrong account'});
 if(action==='start'||action==='pair'){
  const phone=String(body.phone||'').replace(/\D/g,'');
  if(action==='pair'&&!/^\d{10,15}$/.test(phone))return response(res,400,{error:'Número inválido'});
  if(s?.status==='connected'||s?.status==='binding')return response(res,200,state(s));
  if(action==='pair'&&body.expectedPhone&&body.expectedPhone!==phone)return response(res,409,{error:'Usá el número original de esta bandeja'});
  s=await start(account,user,inbox,action==='pair'?phone:null,body.expectedPhone);
  return response(res,200,state(s));
 }
 if(action==='logout'){
  if(s){const snapshot={...s,phone:s.expectedPhone||s.phone,closed:false};await stop(s,true);sessions.delete(k);if(snapshot.phone)try{await callback(snapshot,{action:'health',state:'paused',lastSyncAt:s.lastSyncAt||null,lastBotTickAt:s.lastBotTickAt||null});}catch{console.warn('[private-wa] pause telemetry failed',inbox);}}
  // Never delete the inbox, messages, notes or other sessions. Remove only this session's restore marker.
  await fs.rm(path.join(folder(account,user,inbox),'session.json'),{force:true});
  return response(res,200,{status:'disconnected'});
 }
 if(action==='media'&&validChat(body.chatId)&&typeof body.messageId==='string'&&body.messageId.length<=250){
  const cached=await mediaCache.get({account,user,inbox,phone:body.linkedNumber},body.chatId,body.messageId);
  if(cached){res.writeHead(200,{'content-type':cached.mime,'cache-control':'no-store','content-length':cached.bytes.length});return res.end(cached.bytes);}
 }
 if(!s||s.status!=='connected'||!s.client||body.linkedNumber!==s.phone)return response(res,409,{error:'WhatsApp no conectado o número distinto'});
 activeSession=s;s.apiPending=(s.apiPending||0)+1;s.lastActivityAt=Date.now();
 if(action==='sync'){void sync(s,body.backfill===true);return response(res,200,state(s));}
 if(action==='new-chat'){
   const phone=String(body.phone||''),text=typeof body.text==='string'?body.text.trim():'';
   if(!/^\d{10,15}$/.test(phone)||!text||text.length>20000)return response(res,400,{error:'Número o mensaje inválido'});
   const number=await s.client.getNumberId(phone);
   const chatId=idOf(number);
   if(!validChat(chatId)||chatId.endsWith('@g.us'))return response(res,404,{error:'El número no está registrado en WhatsApp'});
   let existing=null;try{existing=await s.client.getChatById(chatId);}catch{}
   if(existing?.isLocked)return response(res,404,{error:'Chat no disponible'});
   const sent=await s.client.sendMessage(chatId,text);
   if(!sent)return response(res,502,{error:'WhatsApp no confirmó el envío'});
   try{const chat=await sent.getChat();if(!chat||chat.isLocked)throw Error('Chat unavailable');await write(s,chat,[sent]);return response(res,200,{ok:true,chatId:idOf(chat.id)});}
   catch{s.syncError=true;return response(res,200,{ok:true,chatId,syncPending:true});}
  }
 if(!validChat(body.chatId))return response(res,400,{error:'Chat inválido'});
 const chat=await s.client.getChatById(body.chatId);
 if(!chat||chat.isLocked)return response(res,404,{error:'Chat no disponible'});
 if(action==='archive'){if(body.archived)await bot.cancel(s,chat,'archived').catch(()=>{});await (body.archived?chat.archive():chat.unarchive());await write(s,chat,[],null,true,true);return response(res,200,{ok:true});}
 if(action==='read'){await chat.sendSeen();await write(s,chat,[],null,false);return response(res,200,{ok:true});}
 if(action==='send'){
  await bot.cancel(s,chat).catch(()=>{});
  let sent;
  if(body.media){
   const mime=String(body.media.mime||''),data=String(body.media.data||'');
   if(!/^(image\/(jpeg|png|webp)|video\/(mp4|webm)|audio\/(ogg|webm|mp4|mpeg|wav)|application\/pdf)$/.test(mime)||data.length>22_000_000)return response(res,400,{error:'Formato no admitido'});
   if(mime.startsWith('audio/')&&!body.media.voice)return response(res,400,{error:'Usá el micrófono'});
   sent=await chat.sendMessage(new MessageMedia(mime,data,String(body.media.name||'archivo').slice(0,120)),{sendAudioAsVoice:!!body.media.voice,caption:String(body.text||'').slice(0,1000)});
  }else{const text=String(body.text||'').trim().slice(0,20000);if(!text)return response(res,400,{error:'Mensaje vacío'});sent=await chat.sendMessage(text);}
  if(sent){try{await write(s,chat,[sent]);}catch{s.syncError=true;return response(res,200,{ok:true,syncPending:true});}}return response(res,200,{ok:true});
 }
 if(action==='media'){
  const message=await s.client.getMessageById(String(body.messageId||''));
  if(!message||idOf((await message.getChat()).id)!==body.chatId||!message.hasMedia)return response(res,404,{error:'Archivo no disponible'});
  const media=await message.downloadMedia();if(!media?.data)return response(res,404,{error:'Archivo no disponible'});
  const bytes=Buffer.from(media.data,'base64');if(bytes.length>20_000_000)return response(res,413,{error:'Archivo grande'});
  await mediaCache.put(mediaScope(s),body.chatId,String(body.messageId),media.mimetype,bytes);
   res.writeHead(200,{'content-type':media.mimetype,'cache-control':'no-store','content-length':bytes.length});return res.end(bytes);
 }
 return response(res,405,{error:'Method not allowed'});
 }catch{return response(res,500,{error:'No se pudo completar la operación privada'});}
 finally{if(activeSession){activeSession.apiPending--;activeSession.lastActivityAt=Date.now();}}
}).listen(Number(process.env.PORT||3001),'0.0.0.0');
const root=path.join(dir,'web-inbox');await fs.mkdir(root,{recursive:true,mode:0o700});
async function restoreSlot(account,user,inbox){
 try{
  const saved=await savedSlot(account,user,inbox);if(!saved)return;
  // Restore established sessions only; unfinished QR/code requests are never revived after restart.
  if(saved.expectedPhone)await start(account,user,inbox,null,saved.expectedPhone,saved);
 }catch{}
}
for(const account of await fs.readdir(root)){if(!uuid.test(account))continue;for(const user of await fs.readdir(path.join(root,account))){if(!uuid.test(user))continue;await restoreSlot(account,user,user);try{for(const inbox of await fs.readdir(path.join(root,account,user,'inboxes'))){if(uuid.test(inbox))await restoreSlot(account,user,inbox);}}catch{}}}
async function checkHealth(s){
 if(s.closed||s.status!=='connected'||!s.client||s.healthPending)return;
 const client=s.client;s.healthPending=true;let timer;
 try{
  const st=await Promise.race([client.getState(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('health timeout')),10000);})]);
  if(s.closed||s.client!==client)return;
  if(st!=='CONNECTED')throw Error('nonconnected');
  s.lastHealthAt=new Date().toISOString();s.healthFailures=0;recordHealth(s);
 }catch{
  if(s.closed||s.client!==client)return;
  s.healthFailures=(s.healthFailures||0)+1;
  if(s.healthFailures>=2){s.failureKind='health_check';void reconnect(s,false);}
 }finally{clearTimeout(timer);s.healthPending=false;}
}
async function sendHealth(s){
 if(s.closed||s.telemetryPending||!s.expectedPhone||Date.now()<(s.telemetryRetryAt||0))return;
 s.telemetryPending=true;
 try{
  const state=s.requiresLink?'requires_link':s.status==='connected'&&!s.healthFailures&&Date.now()-Date.parse(s.lastHealthAt||0)<45000?'connected':'reconnecting';
  await callback({...s,phone:s.expectedPhone},{action:'health',state,lastSyncAt:s.lastSyncAt||null,lastBotTickAt:s.lastBotTickAt||null,diagnostic:s.failureKind||null});s.telemetryFailures=0;s.telemetryRetryAt=0;
 }catch(e){s.telemetryFailures=(s.telemetryFailures||0)+1;s.telemetryRetryAt=Date.now()+Math.min(120000,15000*2**Math.min(s.telemetryFailures,3));console.warn('[private-wa] health telemetry unavailable',s.inbox);}
 finally{s.telemetryPending=false;}
}
setInterval(()=>{for(const s of sessions.values())void sendHealth(s);},30000).unref();
// Chromium's WhatsApp Web store can grow across long-running sessions. Recycle
// just the overstressed idle browser through the existing recoverable profile.
const inspectMemory=createMemoryGuard({
 hasPending:s=>syncQueue.hasPending(s),
 recycle:async(s,memory)=>{
  console.info('[private-wa] memory recovery', {residentMiB:Math.round(memory.residentMiB),swapMiB:Math.round(memory.swapMiB)});
  s.failureKind='memory_recovery';
  await reconnect(s,false);
 }
});
setInterval(()=>{void inspectMemory(sessions.values()).catch(()=>console.warn('[private-wa] memory sample unavailable'));},67000).unref();
// Live message_create events remain immediate; periodic reconciliation is a safety net.
setInterval(()=>{for(const s of sessions.values())if(Date.now()>=(s.syncRetryAt||0)&&(s.recover||s.syncError||Date.now()-Date.parse(s.lastSyncAt||0)>=300000))void sync(s);},60000).unref();
setInterval(()=>{supervisorAt=Date.now();for(const s of sessions.values()){
 if(s.closed)continue;
 if(s.reconnecting&&Date.now()-(s.reconnectAt||Date.now())>45000){console.error('[private-wa] stuck reconnect; restarting worker',s.inbox);process.exit(1);}
 if(s.status==='connected')void checkHealth(s);
 if(s.status==='binding'&&s.client&&!s.bindingPending)void bindReady(s,s.client).catch(()=>{});
 if(['starting','reconnecting'].includes(s.status)&&s.client&&Date.now()-s.startedAt>180000)void reconnect(s,false);
 if(s.status==='reconnecting'&&!s.client&&!s.connecting&&!s.reconnecting&&!s.timer&&!s.requiresLink)void connect(s);
}},15000).unref();
let shuttingDown=false;
async function shutdown(){if(shuttingDown)return;shuttingDown=true;await Promise.allSettled([...sessions.values()].map(s=>stop(s,false)));process.exit(0);}
process.once('SIGTERM',()=>void shutdown());process.once('SIGINT',()=>void shutdown());
setInterval(()=>{for(const s of sessions.values()){
 if(s.closed||s.status!=='connected'||s.botTickPending||Date.now()<(s.botRetryAt||0))continue;
 s.botTickPending=true;
 s.events=s.events.then(async()=>{await bot.tick(s);s.lastBotTickAt=new Date().toISOString();s.botFailures=0;s.botRetryAt=0;}).catch(()=>{s.botFailures=(s.botFailures||0)+1;s.botRetryAt=Date.now()+Math.min(60000,7500*2**Math.min(s.botFailures,3));console.error('[private-wa-bot] tick failed',s.inbox);}).finally(()=>{s.botTickPending=false;});
}},15000).unref();
