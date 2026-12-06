import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createMediaCache} from './media-cache.mjs';
const scope={account:'11111111-1111-1111-1111-111111111111',user:'22222222-2222-2222-2222-222222222222',inbox:'33333333-3333-3333-3333-333333333333',phone:'549123456789'};
test('persists files across cache instances and isolates users, phones, chats and inboxes',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'private-media-'));
 try{
  const bytes=Buffer.from('audio');
  assert.equal(await createMediaCache(root).put(scope,'123@c.us','message','audio/ogg',bytes),true);
  const cache=createMediaCache(root);assert.deepEqual(await cache.get(scope,'123@c.us','message'),{mime:'audio/ogg',bytes});
  assert.equal(await cache.get({...scope,user:'44444444-4444-4444-4444-444444444444'},'123@c.us','message'),null);
  assert.equal(await cache.get({...scope,inbox:'44444444-4444-4444-4444-444444444444'},'123@c.us','message'),null);
  assert.equal(await cache.get({...scope,phone:'549987654321'},'123@c.us','message'),null);
  assert.equal(await cache.get(scope,'124@c.us','message'),null);
  assert.equal(await cache.put(scope,'../escape','message','audio/ogg',bytes),false);
  assert.equal(await cache.put(scope,'123@c.us','html','text/html',bytes),false);
  assert.equal(await createMediaCache(root,{maxBytes:8}).put(scope,'123@c.us','large','audio/ogg',bytes),false);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
