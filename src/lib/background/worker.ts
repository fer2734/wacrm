import { displayLocalPhone } from '@/lib/whatsapp/phone-utils';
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


type AgendaEmailTask={title:string;kind:string;starts_at:string;client_name:string|null;client_phone:string|null;notes:string|null};
function agendaEmailContent(task:AgendaEmailTask,phase:string,starts:number){
 const kinds:Record<string,string>={call:'Llamada',interview:'Entrevista presencial',video:'Videollamada',task:'Tarea'};
 const kind=kinds[task.kind]??'Actividad';
 const clean=(v:string|null|undefined)=>(v??'').replace(/[\r\n\t]+/g,' ').trim();
 const esc=(v:string)=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
 const digits=(v:string)=>v.replace(/\D/g,'');
 const localPhone=displayLocalPhone;
 const lines=(task.notes??'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 const isPhone=(s:string)=>/^\+?[\d ()-]{10,22}$/.test(s)&&digits(s).length>=10&&digits(s).length<=15;
 const phoneLine=lines.find(isPhone);
 const rawPhone=clean(task.client_phone)||phoneLine||'';
 const name=clean(task.client_name)||(phoneLine&&lines.indexOf(phoneLine)===1?clean(lines[0]):'');
 const phone=rawPhone?localPhone(rawPhone):'';
 const notes=lines.filter(l=>!(name&&l===name)&&!(rawPhone&&isPhone(l)&&localPhone(l)===phone)).join('\n');
 const title=clean(task.title);
 const activity=title&&title.toLowerCase()!==kind.toLowerCase()?kind+' · '+title:kind;
 const timezone='America/Argentina/Salta';
 const date=new Intl.DateTimeFormat('es-AR',{timeZone:timezone,day:'2-digit',month:'2-digit',year:'numeric'}).format(starts);
 const time=new Intl.DateTimeFormat('es-AR',{timeZone:timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(starts);
 const heading=phase==='before'?'Próxima actividad':Date.now()-starts>5*60000?'Actividad pendiente de agenda':'Es la hora de tu actividad';
 const agenda='https://crm.valleautomotores.tech/agenda';
 const wa=phone.length===10?'https://wa.me/549'+phone:'';
 const rows=[['Actividad',activity],['Fecha',date],['Hora',time+' hs (Argentina)'],...(name?[['Cliente',name]]:[]),...(phone?[['Teléfono',phone]]:[])];
 const subject=heading+': '+activity+(name?' · '+name:'')+' · '+date+' '+time+' | Valle Automotores';
 const textContent=[heading,...rows.map(([label,value])=>label+': '+value),...(notes?['','Detalle / notas:',notes]:[]),'',...(wa?['WhatsApp: '+wa]:[]),'Abrir agenda y marcar como cumplida: '+agenda].join('\n');
 const htmlRows=rows.map(([label,value])=>'<tr><td style="padding:7px 12px 7px 0;color:#536477;vertical-align:top">'+esc(label)+'</td><td style="padding:7px 0;color:#142c43;font-weight:600">'+esc(value)+'</td></tr>').join('');
 const htmlContent='<div style="background:#f2f5f8;padding:16px 8px;font-family:Arial,sans-serif;color:#142c43"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #dce4ec;border-radius:12px;overflow:hidden"><div style="background:#142c43;color:#fff;padding:17px 20px;font-weight:bold;letter-spacing:.5px">VALLE AUTOMOTORES · AGENDA</div><div style="padding:20px"><h2 style="font-size:20px;margin:0 0 12px">'+esc(heading)+'</h2><table role="presentation" style="width:100%;font-size:15px;border-collapse:collapse">'+htmlRows+'</table>'+(notes?'<div style="background:#f2f5f8;padding:12px;margin:14px 0;border-radius:7px"><strong>Detalle / notas</strong><div style="margin-top:6px;line-height:1.5">'+esc(notes).replace(/\n/g,'<br>')+'</div></div>':'')+'<div style="margin-top:18px"><a href="'+agenda+'" style="display:inline-block;background:#20577d;color:#fff;text-decoration:none;border-radius:7px;padding:12px 16px;font-weight:bold">Abrir agenda</a> '+(wa?'<a href="'+wa+'" style="display:inline-block;background:#217044;color:#fff;text-decoration:none;border-radius:7px;padding:12px 16px;font-weight:bold;margin-top:6px">WhatsApp</a>':'')+'</div><p style="font-size:13px;color:#536477;margin-bottom:0">Una vez realizada la actividad, marcala como cumplida en el CRM.</p></div></div></div>';
 return {subject,textContent,htmlContent};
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
   const {data:task,error:te}=await db.from('advisor_tasks').select('title,kind,starts_at,client_name,client_phone,notes,completed,email_alarm_fired_for').eq('id',job.task_id).eq('user_id',job.user_id).eq('account_id',job.account_id).maybeSingle();
   if(pe||ae||te){await finish(retry());return;}
   const email=auth.user?.email;
   const starts=Date.parse(job.starts_at);
   if(!task||task.completed||Date.parse(task.starts_at)!==starts||(job.phase==='before'&&Date.now()>=starts)||Date.now()-starts>86400000||(job.phase==='due'&&task.email_alarm_fired_for&&Date.parse(task.email_alarm_fired_for)===starts)){await finish({status:'skipped',last_error:'Activity completed, rescheduled, expired or previously claimed'});return;}
   if(!profile?.email||!email||!auth.user?.email_confirmed_at||email.toLowerCase()!==profile.email.trim().toLowerCase()){await finish({status:'skipped',last_error:'No verified registered email'});return;}
   const content=agendaEmailContent(task,job.phase,starts);
   dispatching=true;
   const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sender:{email:sender,name:process.env.BREVO_SENDER_NAME||'Valle Automotores'},to:[{email}],...content}),signal:AbortSignal.timeout(15000)});
   if(response.ok){const result=await response.json().catch(()=>({}));await finish({status:'sent',sent_at:new Date().toISOString(),provider_id:result.messageId??null,last_error:null});}
   else if(response.status===429)await finish(retry());
   else await finish({status:response.status>=500?'uncertain':'failed',last_error:'Brevo HTTP '+response.status});
  }catch{await finish(dispatching?{status:'uncertain',last_error:'Send outcome unknown'}:retry());}
 }));
}
