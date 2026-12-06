import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validChat=/^[0-9-]+@(c\.us|lid|g\.us)$/;
const mimePattern=/^(image\/(jpeg|png|webp|gif)|audio\/[a-z0-9.+-]+|video\/(mp4|webm)|application\/pdf)(;[ -~]{0,120})?$/i;
const MAX_FILE=20_000_000;
export function createMediaCache(root,{maxBytes=256_000_000}={}){
 const pending=new Map();
 function address(scope,chat,id){
  if(!scope||![scope.account,scope.user,scope.inbox].every(v=>typeof v==='string'&&uuid.test(v))||!/^\d{8,18}$/.test(scope.phone||'')||typeof chat!=='string'||!validChat.test(chat)||typeof id!=='string'||!id||id.length>250)return null;
  const dir=path.join(root,hash([scope.account,scope.user,scope.inbox,scope.phone]));
  return {dir,file:path.join(dir,hash([chat,id])+'.bin')};
 }
 async function get(scope,chat,id){
  const loc=address(scope,chat,id);if(!loc)return null;
  try{
   const raw=await fs.readFile(loc.file);if(raw.length<5||raw.length>MAX_FILE+256)return null;
   const size=raw.readUInt32BE(0);if(size<1||size>252||4+size>=raw.length)return null;
   const mime=raw.subarray(4,4+size).toString('utf8');if(!mimePattern.test(mime))return null;
   return {mime,bytes:raw.subarray(4+size)};
  }catch{return null;}
 }
 async function put(scope,chat,id,mime,bytes){
  const loc=address(scope,chat,id);if(!loc||typeof mime!=='string'||!mimePattern.test(mime)||!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_FILE)return false;
  const previous=pending.get(loc.dir)||Promise.resolve();
  const job=previous.catch(()=>{}).then(async()=>{
   if(await get(scope,chat,id))return true;
   await fs.mkdir(loc.dir,{recursive:true,mode:0o700});
   let used=0;for(const f of await fs.readdir(loc.dir)){try{used+=(await fs.stat(path.join(loc.dir,f))).size;}catch{}}
   const header=Buffer.from(mime,'utf8'),size=Buffer.alloc(4);size.writeUInt32BE(header.length);
   if(used+bytes.length+header.length+4>maxBytes)return false;
   const temp=loc.file+'.'+crypto.randomUUID()+'.tmp';
   try{await fs.writeFile(temp,Buffer.concat([size,header,bytes]),{mode:0o600});await fs.rename(temp,loc.file);return true;}finally{await fs.rm(temp,{force:true}).catch(()=>{});}
  });
  pending.set(loc.dir,job);try{return await job;}catch{return false;}finally{if(pending.get(loc.dir)===job)pending.delete(loc.dir);}
 }
 return {get,put};
}
