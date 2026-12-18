import {supabaseAdmin} from "@/lib/flows/admin-client";
type PushState={started:boolean;busy:boolean};
const host=globalThis as typeof globalThis&{vallePushWorker?:PushState};
export function startPushWorker(){
 if(host.vallePushWorker?.started||process.env.VALLE_PUSH_ENABLED==="false")return;
 const state={started:true,busy:false};host.vallePushWorker=state;
 let failures=0,retryAt=0;
 const tick=async()=>{
  if(state.busy||Date.now()<retryAt)return;state.busy=true;
  try{
   const db=supabaseAdmin();
   const {data,error}=await db.from("valle_push_devices").select("id").limit(1);
   if(error)throw new Error("Push device lookup failed");
   if(!data?.length){failures=0;return;}
   const {error:dispatchError}=await db.functions.invoke("valle-push",{body:{action:"dispatch"}});
   if(dispatchError)throw new Error("Push dispatch unavailable");
   failures=0;retryAt=0;
  }catch{failures++;retryAt=Date.now()+Math.min(300000,30000*2**Math.min(failures,4));console.error("[valle-push] dispatch unavailable");}finally{state.busy=false;}
 };
 const timer=setInterval(()=>void tick(),30000);timer.unref();const initial=setTimeout(()=>void tick(),7500);initial.unref();
}
