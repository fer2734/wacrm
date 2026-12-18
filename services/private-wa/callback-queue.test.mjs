import test from 'node:test';
import assert from 'node:assert/strict';
import {createCallbackQueue} from './callback-queue.mjs';
test('live callbacks retain capacity and maintenance runs one at a time',async()=>{
 const queue=createCallbackQueue(2,1),seen=[];
 let release;const hold=new Promise(r=>release=r);
 const first=queue.run(async()=>{seen.push('history');await hold;},true);
 const next=queue.run(async()=>{seen.push('health');},true);
 const live=queue.run(async()=>{seen.push('message');});
 await live;assert.deepEqual(seen,['history','message']);
 release();await Promise.all([first,next]);assert.deepEqual(seen,['history','message','health']);
});
test('errors do not block the queue',async()=>{
 const queue=createCallbackQueue(1,1);
 await assert.rejects(queue.run(()=>{throw Error('timeout');}));
 assert.equal(await queue.run(()=>42),42);
});
