type WindowMessage={message_id:string;sent_at:string};
const stamp=(v:string)=>{const ms=Date.parse(v);return Number.isFinite(ms)?ms:Number.POSITIVE_INFINITY;};
function compare<T extends WindowMessage>(a:T,b:T){
 const x=stamp(a.sent_at),y=stamp(b.sent_at);
 return (x===y?0:x<y?-1:1)||(a.message_id===b.message_id?0:a.message_id<b.message_id?-1:1);
}
export function mergePrivateMessageChanges<T extends WindowMessage>(previous:T[],changedIds:string[],rows:T[],limit:number):T[]{
 const ids=new Set(changedIds),merged=new Map(previous.filter(r=>!ids.has(r.message_id)).map(r=>[r.message_id,r]));
 for(const row of rows)if(ids.has(row.message_id))merged.set(row.message_id,row);
 const next=[...merged.values()].sort(compare).slice(-Math.max(1,limit));
 return JSON.stringify(previous)===JSON.stringify(next)?previous:next;
}
