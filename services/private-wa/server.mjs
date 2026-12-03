import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import WA from 'whatsapp-web.js';
const {Client,LocalAuth,MessageMedia}=WA;
const dir=process.env.DATA_DIR||'/data', secret=process.env.GATEWAY_TOKEN||'', callbackSecret=process.env.LEAD_CALLBACK_SECRET||'';
const callbackURL=new URL('/api/private-wa/sync',process.env.LEAD_CALLBACK_URL);
if(secret.length<32||callbackSecret.length<32)throw Error('Missing private gateway secrets');
const sessions=new Map(),uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validChat=id=>typeof id==='string'&&/^[0-9-]+@(c\.us|lid|g\.us)$/.test(id);
const folder=(account,user)=>path.join(dir,'web-inbox',account,user);
const key=(account,user)=>account+':'+user;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const date=t=>new Date(Number(t)*1000).toISOString();
const idOf=o=>o?._serialized||o?.id?._serialized||'';
function msg(m){return {message_id:idOf(m.id),body:m.body||'',kind:m.type||'chat',from_me:!!m.fromMe,has_media:!!m.hasMedia,sent_at:date(m.timestamp)};}
async function callback(s,payload){
 if(!s.phone||s.closed)throw Error('Session unavailable');
 const raw=JSON.stringify({...payload,accountId:s.account,userId:s.user,linkedNumber:s.phone});
 const result=await fetch(callbackURL,{method:'POST',headers:{'content-type':'application/json','x-valle-signature':crypto.createHmac('sha256',callbackSecret).update(raw).digest('hex')},body:raw,signal:AbortSignal.timeout(25000)});
 if(!result.ok)throw Error('Private sync '+result.status);
 return result.json();
}
async function metadata(s,chat,extra=false){
 const id=idOf(chat.id),out={chat_id:id,name:chat.name||'',archived:!!chat.archived,unread_count:chat.unreadCount||0};
 if(id.endsWith('@c.us'))out.phone=id.split('@')[0];
 if(extra&&!chat.isGroup){
  try{const contact=await chat.getContact();if(id.endsWith("@c.us")&&contact?.number&&/^\d{8,18}$/.test(contact.number))out.phone=contact.number;if(!out.name)out.name=contact.name||contact.pushname||'';}catch{}
  if(id.endsWith("@lid")){try{const [mapped]=await s.client.getContactLidAndPhone([id]);const pn=String(mapped?.pn||"").split("@")[0];if(/^\d{8,18}$/.test(pn))out.phone=pn;}catch{}}
  try{out.labels=(await chat.getLabels()).map(l=>({id:String(l.id),name:l.name,color:l.hexColor||l.color}));}catch{}
  try{out.wa_note=(await chat.getCustomerNote())?.content||null;}catch{}
 }
 return out;
}
async function write(s,chat,messages=[],cursor=null,extra=false){
 const c=await metadata(s,chat,extra);
 if(!validChat(c.chat_id))return;
 const rows=messages.filter(m=>m?.id&&m.timestamp).map(msg).filter(m=>m.message_id);
 for(let i=0;i<rows.length;i+=50)await callback(s,{action:'batch',chat:c,messages:rows.slice(i,i+50)});
 if(!rows.length||cursor)await callback(s,{action:'batch',chat:c,messages:[],...(cursor?{cursor}: {})});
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
async function sync(s){
 if(s.status!=='connected'||s.syncing||s.closed)return;
 s.syncing=true;s.syncError=false;
 try{
  await callback(s,{action:'connected'});
  const known=await cursors(s);
  const chats=(await s.client.getChats()).filter(c=>validChat(idOf(c.id))&&!c.isLocked);
  // First import is bounded. Subsequent imports walk back only to the saved checkpoint.
  for(const chat of chats){
   if(s.closed||s.status!=='connected')break;
   const old=known.get(idOf(chat.id)),last=chat.lastMessage,lastId=idOf(last?.id);
   if(old?.sync_cursor&&lastId===old.sync_cursor){await write(s,chat,[],null,true);continue;}
   let limit=old?.sync_cursor?30:100,messages=await chat.fetchMessages({limit});
   while(old?.sync_cursor&&!messages.some(m=>idOf(m.id)===old.sync_cursor)&&messages.length>=limit&&limit<1000){
    limit=Math.min(limit*2,1000);messages=await chat.fetchMessages({limit});
   }
   const idx=old?.sync_cursor?messages.findIndex(m=>idOf(m.id)===old.sync_cursor):-1;
   // With a missing checkpoint, store the available recent interval (deduped in DB).
   const fresh=idx>=0?messages.slice(idx+1):messages;
   const tail=messages.at(-1);
   await write(s,chat,fresh,tail?{id:idOf(tail.id),at:date(tail.timestamp)}:null,true);
  }
 }catch{ s.syncError=true; }finally{s.syncing=false;}
}
function queueEvent(s,m){
 if(s.closed)return;
 s.events=s.events.then(async()=>{
 if(s.closed||s.status!=='connected')return;
 const chat=await m.getChat();if(chat.isLocked||!validChat(idOf(chat.id)))return;
 await write(s,chat,[m],null,false);
 }).catch(()=>{s.syncError=true;});
}
async function connect(s){
 if(s.client||s.closed)return;
 s.status='starting';s.qr=null;s.code=null;
 const client=new Client({authStrategy:new LocalAuth({dataPath:folder(s.account,s.user)}),puppeteer:{executablePath:process.env.PUPPETEER_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage']},...(s.pairPhone?{pairWithPhoneNumber:{phoneNumber:s.pairPhone,showNotification:true,intervalMs:180000}}:{})});
 s.client=client;
 client.on('qr',async qr=>{if(s.closed||s.client!==client)return;s.status='pairing';s.qr=await QRCode.toDataURL(qr,{width:320,margin:2});});
 client.on('code',code=>{if(s.closed||s.client!==client)return;s.status='pairing';s.code=code;s.qr=null;});
 client.on('ready',async()=>{
  if(s.closed||s.client!==client)return;
  const wid=client.info?.wid;let phone=String(wid?.user||'');
  if(wid?.server==='lid'){try{const [mapped]=await client.getContactLidAndPhone([idOf(wid)]);phone=String(mapped?.pn||'').split('@')[0];}catch{phone='';}}
  if(s.closed||s.client!==client)return;s.phone=phone.replace(/\D/g,'');
  if(!/^\d{8,18}$/.test(s.phone)){s.status='error';return;}
  s.status='connected';s.qr=null;s.code=null;s.pairPhone=null;void sync(s);
 });
 client.on('message_create',m=>queueEvent(s,m));
 client.on('disconnected',reason=>{if(s.client!==client||s.closed)return;void reconnect(s,reason==='LOGOUT');});
 client.on('auth_failure',()=>{if(s.client===client&&!s.closed)void reconnect(s,true);});
 void client.initialize().catch(()=>{if(s.client===client&&!s.closed)void reconnect(s,false);});
}
async function reconnect(s,loggedOut){
 if(s.reconnecting||s.closed)return;s.reconnecting=true;
 const c=s.client;s.client=null;s.qr=null;s.code=null;s.status='disconnected';
 try{await c?.destroy();}catch{}
 s.reconnecting=false;
 if(!loggedOut&&!s.closed){clearTimeout(s.timer);s.timer=setTimeout(()=>void connect(s),8000);}
}
async function start(account,user,pairPhone){
 const k=key(account,user);
 let s=sessions.get(k);
 if(!s){s={account,user,status:'starting',client:null,qr:null,code:null,phone:null,closed:false,pairPhone,events:Promise.resolve(),syncing:false};sessions.set(k,s);
 await fs.mkdir(folder(account,user),{recursive:true,mode:0o700});
 await fs.writeFile(path.join(folder(account,user),'session.json'),JSON.stringify({account,user}),{mode:0o600});
 }
 if(pairPhone)s.pairPhone=pairPhone;
 if(!s.client)await connect(s);
 return s;
}
function response(res,status,payload){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(payload));}
function auth(req){const a=Buffer.from((req.headers.authorization||'').replace(/^Bearer\s+/i,'')),b=Buffer.from(secret);return a.length===b.length&&crypto.timingSafeEqual(a,b);}
async function read(req){const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>23_000_000)throw Error('Payload too large');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString()||'{}');}
const state=s=>({status:s?.status||'not_connected',qr:s?.qr||null,code:s?.code||null,phone:s?.phone||null,syncing:!!s?.syncing,syncError:!!s?.syncError});
http.createServer(async(req,res)=>{
 if(req.url==='/health')return response(res,200,{ok:true});
 if(!auth(req))return response(res,401,{error:'Unauthorized'});
 try{
 const url=new URL(req.url,'http://localhost'),m=url.pathname.match(/^\/session\/([a-f0-9-]{36})\/(start|status|pair|logout|send|media|archive|read|sync)$/i),account=req.headers['x-account-id'];
 if(!m||!uuid.test(m[1])||!uuid.test(account||''))return response(res,404,{error:'Not found'});
 const [,user,action]=m,k=key(account,user);let s=sessions.get(k);
 if(action==='status'&&req.method==='GET')return response(res,200,state(s));
 if(req.method!=='POST')return response(res,405,{error:'Method not allowed'});
 const body=await read(req);
 if(body.accountId!==account)return response(res,403,{error:'Wrong account'});
 if(action==='start'||action==='pair'){
  const phone=String(body.phone||'').replace(/\D/g,'');
  if(action==='pair'&&!/^\d{10,15}$/.test(phone))return response(res,400,{error:'Número inválido'});
  s=await start(account,user,action==='pair'?phone:null);
  if(action==='pair'&&s.status!=='connected'){
   // Existing QR session can switch to code once the browser is ready.
   if(s.qr&&s.client){try{s.code=await s.client.requestPairingCode(phone);s.qr=null;}catch{}}
   for(let i=0;i<30&&!s.code&&s.status!=='connected';i++)await sleep(500);
  }
  return response(res,200,state(s));
 }
 if(action==='logout'){
  if(s){s.closed=true;clearTimeout(s.timer);sessions.delete(k);try{await s.client?.logout();}catch{try{await s.client?.destroy();}catch{}}await fs.rm(folder(account,user),{recursive:true,force:true});}
  return response(res,200,{status:'disconnected'});
 }
 if(!s||s.status!=='connected'||!s.client||body.linkedNumber!==s.phone)return response(res,409,{error:'WhatsApp no conectado o número distinto'});
 if(action==='sync'){void sync(s);return response(res,200,state(s));}
 if(!validChat(body.chatId))return response(res,400,{error:'Chat inválido'});
 const chat=await s.client.getChatById(body.chatId);
 if(!chat||chat.isLocked)return response(res,404,{error:'Chat no disponible'});
 if(action==='archive'){await (body.archived?chat.archive():chat.unarchive());await write(s,chat,[],null,true);return response(res,200,{ok:true});}
 if(action==='read'){await chat.sendSeen();await write(s,chat,[],null,false);return response(res,200,{ok:true});}
 if(action==='send'){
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
  res.writeHead(200,{'content-type':media.mimetype,'cache-control':'no-store','content-length':bytes.length});return res.end(bytes);
 }
 return response(res,405,{error:'Method not allowed'});
 }catch{return response(res,500,{error:'No se pudo completar la operación privada'});}
}).listen(Number(process.env.PORT||3001),'0.0.0.0');
const root=path.join(dir,'web-inbox');await fs.mkdir(root,{recursive:true,mode:0o700});
for(const account of await fs.readdir(root)){if(!uuid.test(account))continue;for(const user of await fs.readdir(path.join(root,account))){if(!uuid.test(user))continue;try{await fs.access(path.join(folder(account,user),'session.json'));await start(account,user,null);}catch{}}}
setInterval(()=>{for(const s of sessions.values())void sync(s);},120000).unref();
