// Serialize reconciliation across inboxes; live message events remain independent.
export function createSyncQueue(run,onError=()=>{}){
 const pending=new Map();
 let draining=false;
 async function drain(){
  if(draining)return;
  draining=true;
  try{
   while(pending.size){
    const [session,backfill]=pending.entries().next().value;
    pending.delete(session);
    try{await run(session,backfill);}catch(error){onError(error,session);}
   }
  }finally{draining=false;if(pending.size)void drain();}
 }
 return {hasPending(session){return pending.has(session);},enqueue(session,backfill=false){
  pending.set(session,!!backfill||!!pending.get(session));
  void drain();
 }};
}
