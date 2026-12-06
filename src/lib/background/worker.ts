import {supabaseAdmin} from '@/lib/flows/admin-client';
import {processMobilePush} from './mobile-push';
import {processAssignmentEmails} from './assignment-email';
import {processIdleSalesRuns} from './sales-followup';
import {processMemberDeletions} from '@/lib/auth/member-deletion';
type State={started:boolean;busy:boolean;lastTick:string|null;lastSuccess:string|null};
const host=globalThis as typeof globalThis&{valleFollowupWorker?:State};
export function workerState(){return host.valleFollowupWorker??{started:false,busy:false,lastTick:null,lastSuccess:null}}
export function startFollowupWorker(){if(host.valleFollowupWorker?.started)return;const state:State={started:true,busy:false,lastTick:null,lastSuccess:null};host.valleFollowupWorker=state;
 const tick=async()=>{if(state.busy)return;state.busy=true;state.lastTick=new Date().toISOString();try{const results=await Promise.allSettled([processIdleSalesRuns(),processMemberDeletions(),processAssignmentEmails(),processAgendaEmails(),processMobilePush()]);const jobs=['sales','member-deletions','assignment-email','agenda-email','mobile-push'];results.forEach((result,i)=>{if(result.status==='rejected')console.error('[background '+jobs[i]+']',result.reason instanceof Error?result.reason.message:'worker error')});if(results.every(result=>result.status==='fulfilled'))state.lastSuccess=new Date().toISOString()}catch(error){console.error('[sales-followup]',error instanceof Error?error.message:'worker error')}finally{state.busy=false}};
 const timer=setInterval(()=>void tick(),15000);timer.unref();void tick();
}

async function processAgendaEmails(){
 const key=process.env.BREVO_API_KEY,sender=process.env.BREVO_SENDER_EMAIL;if(!key||!sender)return;
 const db=supabaseAdmin();const now=new Date().toISOString();
 const {data,error}=await db.from('advisor_tasks').select('id,user_id,account_id,title,starts_at,email_alarm_fired_for').eq('completed',false).lte('starts_at',now).gte('starts_at',new Date(Date.now()-86400000).toISOString()).order('starts_at').limit(250);
 if(error)throw new Error('Agenda email query failed');
 for(const task of (data??[]).filter(t=>t.email_alarm_fired_for!==t.starts_at).slice(0,20)){
  const {data:profile}=await db.from('profiles').select('email').eq('user_id',task.user_id).eq('account_id',task.account_id).maybeSingle();
  const {data:auth}=await db.auth.admin.getUserById(task.user_id);
  const email=auth.user?.email;if(!profile?.email||!email||!auth.user?.email_confirmed_at||email.toLowerCase()!==profile.email.trim().toLowerCase())continue;
  let claim=db.from('advisor_tasks').update({email_alarm_fired_for:task.starts_at}).eq('id',task.id).eq('starts_at',task.starts_at).eq('completed',false);
  claim=task.email_alarm_fired_for===null?claim.is('email_alarm_fired_for',null):claim.eq('email_alarm_fired_for',task.email_alarm_fired_for);
  const {data:claimed,error:ce}=await claim.select('id').maybeSingle();if(ce){console.error('[agenda-email] claim failed',ce.code);continue;}if(!claimed)continue;
  try{const when=new Date(task.starts_at).toLocaleString('es-AR',{timeZone:'America/Argentina/Salta'});const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json'},body:JSON.stringify({sender:{email:sender,name:process.env.BREVO_SENDER_NAME||'Valle Automotores'},to:[{email}],subject:'Recordatorio de agenda | Valle Automotores',textContent:'Tenés una actividad agendada: '+task.title+'\nFecha y hora: '+when+'\nhttps://crm.valleautomotores.tech/agenda'}),signal:AbortSignal.timeout(15000)});if(response.status===429)await db.from('advisor_tasks').update({email_alarm_fired_for:task.email_alarm_fired_for}).eq('id',task.id).eq('email_alarm_fired_for',task.starts_at);else if(!response.ok)console.error('[agenda-email] Brevo HTTP',response.status);}catch{console.warn('[agenda-email] send outcome uncertain');}
 }
}
