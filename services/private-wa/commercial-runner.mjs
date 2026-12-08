import {isCommercialOpening,newRun,promptFor,replyToRun,idleAction} from './commercial-flow.mjs';

export function createPrivateBot({callback,write,idOf}){
 const direct=id=>typeof id==='string'&&/^\d+@(c\.us|lid)$/.test(id);
 const msgId=m=>idOf(m?.id);
 const context=(s,chatId,messageId)=>callback(s,{action:'bot-context',chatId,messageId});
 const save=async(s,chatId,rev,state)=>{
  const v=await callback(s,{action:'bot-save',chatId,revision:rev,state});
  return v.saved?v.revision:null;
 };
 const closed=(st,reason)=>({...st,status:'manual',reason});
 async function send(s,chat,revision,state,text){
  const id=idOf(chat.id);
  if(!s.client||s.closed||s.status!=='connected')return;
  const rev=await save(s,id,revision,state);
  if(rev===null||!text)return;
  try{
   const sent=await chat.sendMessage(text);
   if(!sent||!msgId(sent))throw Error('No message confirmation');
   const next={...state,botMessageIds:[...(state.botMessageIds||[]),msgId(sent)].slice(-60)};
   // Commit ID before queued echo is processed. No duplicate resend after ambiguous failure.
   await save(s,id,rev,next);
   await write(s,chat,[sent],null,false);
  }catch(e){
   console.error('[private-wa-bot] send failed');
   const cur=await context(s,id);
   if(cur.state?.status==='active')await save(s,id,cur.revision,{...cur.state,status:'error',reason:'send_failed'});
  }
 }
 async function cancel(s,chat,reason='manual_reply'){
  const id=idOf(chat.id);if(!direct(id))return;
  const cur=await context(s,id);
  if(cur.state?.status==='active')await save(s,id,cur.revision,closed(cur.state,reason));
 }
 async function handle(s,chat,m,{recovery=false}={}){
  const id=idOf(chat.id),mid=msgId(m);
  if(!direct(id)||!mid||chat.isGroup||chat.isLocked)return;
  const cur=await context(s,id,mid);
  const st=cur.state;
  if(st){
   if(st.status!=='active')return;
   if(chat.archived||cur.archived){await save(s,id,cur.revision,closed(st,'archived'));return;}
   if(m.fromMe){
    if(!(st.botMessageIds||[]).includes(mid))await save(s,id,cur.revision,closed(st,'manual_reply'));
    return;
   }
   if(mid===st.lastInboundId||(st.seenInboundIds||[]).includes(mid))return;
   if(m.type!=='chat'||!m.body?.trim()){
    await save(s,id,cur.revision,closed(st,'non_text_reply'));return;
   }
   const r=replyToRun(st,m.body,mid);
   if(r){r.state.seenInboundIds=[...(st.seenInboundIds||[]),mid].slice(-60);await send(s,chat,cur.revision,r.state,r.text);}
   return;
  }
  // Only a real, live, first commercial inbound, never historical import, groups, saved contacts or archive.
  if(m.fromMe||m.type!=='chat'||chat.archived||cur.archived||cur.previous||!cur.flow||!isCommercialOpening(m.body))return;
  if(Date.now()-Number(m.timestamp)*1000>(recovery?86400000:120000))return;
  try{
   const contact=await chat.getContact();
   if(!contact||contact.isMyContact||contact.isMe||contact.isGroup)return;
   const recent=await chat.fetchMessages({limit:2});
   if(recent.length!==1||msgId(recent[0])!==mid)return;
  }catch{return;}
  const run=newRun(cur.flow,m.body,mid);
  if(!run||run.status!=='active')return;
  run.seenInboundIds=[mid];
  await send(s,chat,cur.revision,run,promptFor(run));
 }
 async function tick(s){
  if(!s.client||s.closed||s.status!=='connected')return;
  const {rows}=await callback(s,{action:'bot-list'});
  for(const row of rows||[]){
   const st=row.bot_state,r=idleAction(st);
   if(!r)continue;
   try{
    const chat=await s.client.getChatById(row.chat_id);
    if(!chat||chat.isLocked||chat.archived||row.archived){await save(s,row.chat_id,row.bot_revision,closed(st,'archived'));continue;}
    // Check WhatsApp's latest messages, even if an event was missed while disconnected.
    const latest=(await chat.fetchMessages({limit:5})).at(-1);
    if(!latest)continue;
    const mid=msgId(latest);
    if(latest.fromMe&&!(st.botMessageIds||[]).includes(mid)){await cancel(s,chat);continue;}
    if(!latest.fromMe&&mid!==st.lastInboundId&&!(st.seenInboundIds||[]).includes(mid)){
     await write(s,chat,[latest],null,false);
     await handle(s,chat,latest);continue;
    }
    await send(s,chat,row.bot_revision,r.state,r.text);
   }catch(e){console.error('[private-wa-bot] timer check failed');}
  }
 }
 return {handle,tick,cancel};
}
