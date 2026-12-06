import {supabaseAdmin} from "@/lib/flows/admin-client";
import {sendPush} from "@/lib/notifications/web-push";
type Pending={endpoint:string;p256dh:string;auth_key:string;message_id:string;conversation_id:string;content_type:string;message_at:string};
export async function processMobilePush(){
  const db=supabaseAdmin();
  const {data,error}=await db.rpc("crm_push_pending");
  if(error)throw new Error("No se pudo consultar push: "+error.code);
  await Promise.allSettled(((data||[]) as Pending[]).map(async item=>{
    try{
      const status=await sendPush(item,{title:"Valle Automotores",body:item.content_type==="audio"?"Nuevo audio de un cliente":"Nuevo mensaje de un cliente",href:"/inbox?c="+encodeURIComponent(item.conversation_id),tag:"crm-msg-"+item.message_id});
      if(status===404||status===410){await db.from("crm_push_devices").delete().eq("endpoint",item.endpoint).eq("p256dh",item.p256dh);return;}
      if(status>=200&&status<300){await db.from("crm_push_devices").update({cursor_at:item.message_at,cursor_id:item.message_id}).eq("endpoint",item.endpoint).eq("p256dh",item.p256dh).lte("cursor_at",item.message_at);}
      else console.warn("[mobile-push] HTTP",status);
    }catch{console.warn("[mobile-push] envío no confirmado");}
  }));
}
