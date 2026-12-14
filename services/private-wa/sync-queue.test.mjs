import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSyncQueue} from './sync-queue.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('serializes sessions and merges repeated pending sync into backfill',async()=>{
 let release;
 const gate=new Promise(r=>{release=r});
 const first={},second={},third={},calls=[];
 const q=createSyncQueue(async(s,b)=>{calls.push([s,b]);if(s===first)await gate;});
 q.enqueue(first);q.enqueue(second);q.enqueue(second,true);q.enqueue(third);
 assert.deepEqual(calls,[[first,false]]);
 release();await tick();
 assert.deepEqual(calls,[[first,false],[second,true],[third,false]]);
});
test('continues after a failed task',async()=>{
 const calls=[],errors=[];
 const q=createSyncQueue(async(s)=>{calls.push(s);if(s===1)throw Error('test');},e=>errors.push(e.message));
 q.enqueue(1);q.enqueue(2);await tick();
 assert.deepEqual(calls,[1,2]);assert.deepEqual(errors,['test']);
});
