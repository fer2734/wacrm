import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateBot} from './commercial-runner.mjs';
const flow={entry_node_id:'vehicle',nodes:[
 {node_key:'vehicle',node_type:'send_buttons',config:{text:'Vehículo',save_var_key:'tipo_vehiculo',buttons:[{title:'AUTO',reply_id:'auto',next_node_key:'handoff'}]}},
 {node_key:'handoff',node_type:'handoff',config:{round_robin:true}}
]};
function fixture({previous=false,saved=false,archived=false,group=false}={}){
 let revision=0,state=null;
 const sent=[],history=[],callbacks=[];
 const id=group?'1-2@g.us':'12345678901@c.us';
 const session={status:'connected',client:{getChatById:async()=>chat},account:'a',user:'owner',inbox:'private'};
 const msg=(body,id,fromMe=false)=>({id:{_serialized:id},body,fromMe,type:'chat',timestamp:Math.floor(Date.now()/1000)});
 const chat={id:{_serialized:id},archived,isGroup:group,getContact:async()=>({isMyContact:saved}),fetchMessages:async({limit})=>history.slice(-limit),sendMessage:async text=>{sent.push(text);const m=msg(text,'bot-'+sent.length,true);history.push(m);return m;}};
 const callback=async(s,p)=>{
  assert.equal(s.user,'owner');assert.equal(s.inbox,'private');callbacks.push(p.action);
  if(p.action==='bot-context')return {state,revision,previous,archived,flow};
  if(p.action==='bot-save'){if(p.revision!==revision)return {saved:false};state=p.state;return {saved:true,revision:++revision};}
  if(p.action==='bot-list')return {rows:state?.status==='active'?[{chat_id:id,bot_state:state,bot_revision:revision,archived}]:[]};
  throw Error('Unexpected callback');
 };
 const bot=createPrivateBot({callback,write:async()=>{},idOf:o=>o?._serialized||''});
 const inbound=async(text,id='in-1',fromMe=false)=>{const m=msg(text,id,fromMe);history.push(m);await bot.handle(session,chat,m);};
 return {bot,session,chat,sent,history,callbacks,inbound,state:()=>state};
}
test('first inbound starts and outbound bot echo does not stop run',async()=>{
 const f=fixture();await f.inbound('Quiero información de un auto');
 assert.equal(f.state().status,'active');assert.equal(f.sent.length,1);
 await f.bot.handle(f.session,f.chat,f.history.at(-1));assert.equal(f.state().status,'active');
 await f.inbound('1','in-2');assert.equal(f.state().status,'completed');assert.equal(f.sent.length,2);
 assert.match(f.sent[1],/mismo WhatsApp/);
});
test('existing, archived and group chats are ignored; new saved contacts qualify',async()=>{
 for(const cfg of [{previous:true},{archived:true},{group:true}]){
  const f=fixture(cfg);await f.inbound('Quiero financiar un auto');assert.equal(f.sent.length,0);
 }
 const f=fixture();await f.inbound('Hola, cómo estás');assert.equal(f.sent.length,1);
});
test('manual intervention stops the private bot',async()=>{
 const f=fixture();await f.inbound('Quiero comprar una moto');await f.inbound('Te atiendo personalmente','manual',true);
 assert.equal(f.state().status,'manual');await f.inbound('1','in-2');assert.equal(f.sent.length,1);
});
test('idle reminder is once and handoff ends without sending to anyone else',async()=>{
 const f=fixture();await f.inbound('Quiero financiar un auto');f.state().lastPromptAt=Date.now()-301000;
 await f.bot.tick(f.session);assert.equal(f.sent.length,2);assert.equal(f.state().reminded,true);
 await f.bot.tick(f.session);assert.equal(f.sent.length,2);
 f.state().lastPromptAt=Date.now()-601000;await f.bot.tick(f.session);
 assert.equal(f.state().status,'timeout');assert.equal(f.sent.length,2);
});

test('simple greetings start only genuinely new direct chats',async()=>{
 for(const input of ['Hola','Buenas','Info','¿Me pasás más info?','👍','Tengo una duda','1000000']){
  const f=fixture();await f.inbound(input);assert.equal(f.sent.length,1,input);assert.equal(f.state().status,'active');
  for(const cfg of [{previous:true},{archived:true},{group:true}]){
   const excluded=fixture(cfg);await excluded.inbound(input);assert.equal(excluded.sent.length,0,input);
  }
 }
});

test('media openings qualify, system notifications do not',async()=>{
 const f=fixture();const sys={id:{_serialized:'sys'},type:'e2e_notification',fromMe:false,timestamp:Math.floor(Date.now()/1000)};f.history.push(sys);await f.bot.handle(f.session,f.chat,sys);assert.equal(f.sent.length,0);
 const media={id:{_serialized:'media'},type:'ptt',body:'',fromMe:false,timestamp:Math.floor(Date.now()/1000)};f.history.push(media);await f.bot.handle(f.session,f.chat,media);assert.equal(f.sent.length,1);
});

test('new saved contact qualifies without prior conversation',async()=>{const f=fixture({saved:true});await f.inbound('Hola');assert.equal(f.sent.length,1);});
