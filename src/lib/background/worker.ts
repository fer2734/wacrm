import {startPushWorker} from "./push-worker";
import {supabaseAdmin} from '@/lib/flows/admin-client';
import {processAssignmentEmails} from './assignment-email';
import {processIdleSalesRuns} from './sales-followup';
import {processMemberDeletions} from '@/lib/auth/member-deletion';
type State={started:boolean;busy:boolean;lastTick:string|null;lastSuccess:string|null};
const host=globalThis as typeof globalThis&{valleFollowupWorker?:State};
export function workerState(){return host.valleFollowupWorker??{started:false,busy:false,lastTick:null,lastSuccess:null}}
export function startFollowupWorker(){startPushWorker();if(host.valleFollowupWorker?.started)return;const state:State={started:true,busy:false,lastTick:null,lastSuccess:null};host.valleFollowupWorker=state;
 const tick=async()=>{if(state.busy)return;state.busy=true;state.lastTick=new Date().toISOString();try{const results=await Promise.allSettled([processIdleSalesRuns(),processMemberDeletions(),processAssignmentEmails(),processAgendaEmails()]);const jobs=['sales','member-deletions','assignment-email','agenda-email'];results.forEach((result,i)=>{if(result.status==='rejected')console.error('[background '+jobs[i]+']',result.reason instanceof Error?result.reason.message:'worker error')});if(results.every(result=>result.status==='fulfilled'))state.lastSuccess=new Date().toISOString()}catch(error){console.error('[sales-followup]',error instanceof Error?error.message:'worker error')}finally{state.busy=false}};
 const timer=setInterval(()=>void tick(),15000);timer.unref();void tick();
}

async function processAgendaEmails(){
 const key=process.env.BREVO_API_KEY,sender=process.env.BREVO_SENDER_EMAIL;
 if(!key||!sender)throw new Error('Agenda email provider is not configured');
 const db=supabaseAdmin(),now=new Date().toISOString();
 const {error:stale}=await db.from('agenda_email_outbox').update({status:'uncertain',last_error:'Worker interrupted during send'}).eq('status','sending').lt('claimed_at',new Date(Date.now()-300000).toISOString());
 if(stale)throw new Error('Agenda queue recovery unavailable');
 const {data:jobs,error}=await db.from('agenda_email_outbox').select('*').eq('status','pending').lte('next_attempt_at',now).order('next_attempt_at').limit(10);
 if(error)throw new Error('Agenda email queue unavailable');
 await Promise.all((jobs??[]).map(async job=>{
  const {data:claimed,error:ce}=await db.from('agenda_email_outbox').update({status:'sending',claimed_at:now,attempts:job.attempts+1}).eq('notification_id',job.notification_id).eq('status','pending').select('notification_id').maybeSingle();
  if(ce)throw new Error('Agenda email claim failed');
  if(!claimed)return;
  const finish=async(fields:Record<string,unknown>)=>{
   const {error:e}=await db.from('agenda_email_outbox').update(fields).eq('notification_id',job.notification_id).eq('status','sending');
   if(e)throw new Error('Agenda email result write failed');
  };
  const retry=()=>job.attempts<4?{status:'pending',next_attempt_at:new Date(Date.now()+60000*2**job.attempts).toISOString(),last_error:'Temporary lookup or rate limit'}:{status:'failed',last_error:'Retry limit reached'};
  let dispatching=false;
  try{
   const {data:profile,error:pe}=await db.from('profiles').select('email').eq('user_id',job.user_id).eq('account_id',job.account_id).maybeSingle();
   const {data:auth,error:ae}=await db.auth.admin.getUserById(job.user_id);
   const {data:task,error:te}=await db.from('advisor_tasks').select('title,starts_at,completed,email_alarm_fired_for').eq('id',job.task_id).eq('user_id',job.user_id).eq('account_id',job.account_id).maybeSingle();
   if(pe||ae||te){await finish(retry());return;}
   const email=auth.user?.email;
   const starts=Date.parse(job.starts_at);
   if(!task||task.completed||Date.parse(task.starts_at)!==starts||(job.phase==='before'&&Date.now()>=starts)||Date.now()-starts>86400000||(job.phase==='due'&&task.email_alarm_fired_for&&Date.parse(task.email_alarm_fired_for)===starts)){await finish({status:'skipped',last_error:'Activity completed, rescheduled, expired or previously claimed'});return;}
   if(!profile?.email||!email||!auth.user?.email_confirmed_at||email.toLowerCase()!==profile.email.trim().toLowerCase()){await finish({status:'skipped',last_error:'No verified registered email'});return;}
   const when=new Date(starts).toLocaleString('es-AR',{timeZone:'America/Argentina/Salta'});
   const heading=job.phase==='before'?'Próxima actividad de agenda':'Es la hora de tu actividad';
   dispatching=true;
   const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sender:{email:sender,name:process.env.BREVO_SENDER_NAME||'Valle Automotores'},to:[{email}],subject:heading+' | Valle Automotores',textContent:heading+': '+task.title+'\\nFecha y hora: '+when+'\\nhttps://crm.valleautomotores.tech/agenda'}),signal:AbortSignal.timeout(15000)});
   if(response.ok){const result=await response.json().catch(()=>({}));await finish({status:'sent',sent_at:new Date().toISOString(),provider_id:result.messageId??null,last_error:null});}
   else if(response.status===429)await finish(retry());
   else await finish({status:response.status>=500?'uncertain':'failed',last_error:'Brevo HTTP '+response.status});
  }catch{await finish(dispatching?{status:'uncertain',last_error:'Send outcome unknown'}:retry());}
 }));
}
