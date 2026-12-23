import { displayLocalPhone } from '@/lib/whatsapp/phone-utils';
import {formatBotSummary} from '@/lib/inbox/bot-summary';
import {startPushWorker} from "./push-worker";
import {supabaseAdmin} from '@/lib/flows/admin-client';
import {processAssignmentEmails} from './assignment-email';
import {processDailySellerReports} from './daily-seller-report';
import {processIdleSalesRuns} from './sales-followup';
import {processQualityFollowups} from './quality-followup';
import {processMemberDeletions} from '@/lib/auth/member-deletion';
type State={started:boolean;busy:boolean;lastTick:string|null;lastSuccess:string|null};
const host=globalThis as typeof globalThis&{valleFollowupWorker?:State};
export function workerState(){return host.valleFollowupWorker??{started:false,busy:false,lastTick:null,lastSuccess:null}}
let lastMissing=-1;
async function reconcileSales(){
 const {data,error}=await supabaseAdmin().rpc('valle_reconcile_sales_v1');
 if(error)throw new Error('Sales reconciliation unavailable');
 if(data?.unmonitored!==lastMissing){
  lastMissing=data?.unmonitored;
  console.info('[private-wa] linked inboxes without heartbeat:',lastMissing);
 }
 if(data?.reconciled)console.info('[sales] stale assigned runs closed:',data.reconciled);
}
export function startFollowupWorker(){startPushWorker();if(host.valleFollowupWorker?.started)return;const state:State={started:true,busy:false,lastTick:null,lastSuccess:null};host.valleFollowupWorker=state;
 // Stagger periodic work and keep commercial timeouts independent of email
 // delivery. Never start every pending job together after a slow database response.
 const jobs=[{name:'sales',run:processIdleSalesRuns,ms:15000,lane:0},{name:'sales-health',run:reconcileSales,ms:300000,lane:0},{name:'quality-followup',run:processQualityFollowups,ms:30000,lane:2},{name:'agenda-email',run:processAgendaEmails,ms:15000,lane:1},{name:'assignment-email',run:processAssignmentEmails,ms:15000,lane:1},{name:'member-deletions',run:processMemberDeletions,ms:60000,lane:1},{name:'daily-seller-report',run:processDailySellerReports,ms:60000,lane:1}].map((job,i)=>({...job,next:Date.now()+i*2500,failures:0}));
 const active=new Set<number>();
 const tick=async()=>{
  const now=Date.now();state.lastTick=new Date(now).toISOString();
  for(const lane of [0,1,2]){
   if(active.has(lane))continue;
   const job=jobs.filter(j=>j.lane===lane&&j.next<=now).sort((a,b)=>a.next-b.next)[0];
   if(!job)continue;
   active.add(lane);state.busy=true;
   void Promise.resolve().then(job.run).then(()=>{
    job.failures=0;job.next=Math.max(now+job.ms,Date.now()+2000);state.lastSuccess=new Date().toISOString();
   },(error:unknown)=>{
    job.failures++;job.next=Date.now()+Math.min(300000,job.ms*2**Math.min(job.failures,5));
    console.error('[background '+job.name+']',error instanceof Error?error.message:'worker error');
   }).finally(()=>{active.delete(lane);state.busy=active.size>0;});
  }
 };
 const timer=setInterval(()=>void tick(),2500);timer.unref();void tick();
}


type AgendaEmailTask={title:string;kind:string;starts_at:string;client_name:string|null;client_phone:string|null;notes:string|null};
const supervisors=['b64db5cb-ee07-41f0-89ca-6bd9e381bfb8','4e19cc62-ab46-449c-9235-4279c7c0d7b9'];
const valleAccount='b16cd4cb-2330-444a-a97e-c4e11c2b104b';
type AgendaContext={seller:string;clientNotes:string;summary:string;link:string};
async function agendaContext(db:ReturnType<typeof supabaseAdmin>,job:{account_id:string;user_id:string},task:AgendaEmailTask&{contact_id:string|null},seller:string):Promise<AgendaContext>{
 const scope={account_id:job.account_id};
 let clientNotes='',summary='',link='https://crm.valleautomotores.tech/agenda';
 let phone=task.client_phone||'';
 if(task.contact_id){
  const {data:contact,error}=await db.from('contacts').select('id,name,phone,sales_info').match(scope).eq('id',task.contact_id).maybeSingle();
  if(error)throw error;
  const {data:conv,error:ce}=await db.from('conversations').select('id').match(scope).eq('contact_id',task.contact_id).eq('assigned_agent_id',job.user_id).order('last_message_at',{ascending:false}).limit(1).maybeSingle();
  if(ce)throw ce;
  if(contact&&conv){
   const [{data:notes,error:ne},{data:flow,error:fe},{data:alias,error:ae}]=await Promise.all([
    db.from('contact_notes').select('note_text,created_at').match(scope).eq('contact_id',contact.id).order('created_at',{ascending:false}),
    db.from('flow_runs').select('vars').match(scope).eq('conversation_id',conv.id).order('started_at',{ascending:false}).limit(1).maybeSingle(),
    db.from('contact_aliases').select('alias').match(scope).eq('contact_id',contact.id).eq('user_id',job.user_id).maybeSingle()
   ]);
   if(ne||fe||ae)throw ne||fe||ae;
   task.client_name=alias?.alias||contact.name||task.client_name;
   task.client_phone=contact.phone||task.client_phone;
   phone=task.client_phone||phone;
   clientNotes=(notes||[]).map(n=>String(n.note_text||'').startsWith('audio-note:')?'[Nota de audio disponible en CRM]':String(n.note_text||'')).filter(Boolean).join('\n\n');
   summary=[contact.sales_info,formatBotSummary(flow?.vars)].filter(Boolean).join('\n\n');
   link='https://crm.valleautomotores.tech/inbox?c='+encodeURIComponent(conv.id);
  }
 }
 // Only the alarm owner's private chats may contribute notes; ambiguous matches are ignored.
 if(!phone){phone=(task.notes||'').split(/\r?\n/).find(l=>/^\+?[\d ()-]{10,22}$/.test(l.trim()))||'';}
 const digits=phone.replace(/\D/g,'');
 const local=digits.replace(/^549(?=\d{10}$)/,'').replace(/^54(?=\d{10}$)/,'');
 if(/^\d{10}$/.test(local)){
  const variants=[local,'54'+local,'549'+local,'+54'+local,'+549'+local];
  const {data:chats,error:pe}=await db.from('private_wa_chats').select('chat_id,linked_number,phone,name,alias,wa_note,wa_note_created_at,wa_note_modified_at,local_note,bot_state').match(scope).eq('user_id',job.user_id).in('phone',variants).not('chat_id','like','%@g.us').limit(2);
  if(pe)throw pe;
  if(chats?.length===1){
   const c=chats[0];
   const {data:pn,error:ne}=await db.from('private_wa_notes').select('body,audio_path,created_at').match({...scope,user_id:job.user_id,linked_number:c.linked_number,chat_id:c.chat_id}).order('created_at',{ascending:false});
   if(ne)throw ne;
   task.client_name=task.client_name||c.alias||c.name;
   task.client_phone=task.client_phone||c.phone;
   const noteDates=[c.wa_note_created_at?'Creada: '+new Date(c.wa_note_created_at).toLocaleString('es-AR',{timeZone:'America/Argentina/Salta'}):'',c.wa_note_modified_at?'Última edición: '+new Date(c.wa_note_modified_at).toLocaleString('es-AR',{timeZone:'America/Argentina/Salta'}):''].filter(Boolean).join(' · ');
   const privateNotes=[c.wa_note?['WhatsApp Business: '+c.wa_note,noteDates].filter(Boolean).join('\n'):'',c.local_note,...(pn||[]).map(n=>[n.body,n.audio_path?'[Nota de audio disponible en CRM]':''].filter(Boolean).join(' '))].filter(Boolean).join('\n\n');
   clientNotes=[clientNotes,privateNotes].filter(Boolean).join('\n\n');
   summary=[summary,formatBotSummary(c.bot_state?.vars)].filter(Boolean).join('\n\n');
  }
 }
 return {seller,clientNotes,summary,link};
}
function agendaEmailContent(task:AgendaEmailTask,phase:string,starts:number,ctx:AgendaContext){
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
 const rows=[['Vendedor',ctx.seller],['Actividad',activity],['Fecha',date],['Hora',time+' hs (Argentina)'],['Cliente',name||'No informado'],['Teléfono',phone||'No informado']];
 const subject='Agenda · '+clean(ctx.seller)+' · '+heading+': '+activity+(name?' · '+name:'')+' · '+date+' '+time+' | Valle Automotores';
 const textContent=[heading,...rows.map(([label,value])=>label+': '+value),...(notes?['','Motivo / detalle de agenda:',notes]:[]),'','Notas del cliente:',ctx.clientNotes||'Sin notas registradas','','Resumen del BOT / información comercial:',ctx.summary||'Sin resumen registrado','',...(wa?['WhatsApp: '+wa]:[]),'Abrir conversación o agenda: '+ctx.link].join('\n');
 const section=(label:string,value:string)=>'<div style="background:#f2f5f8;padding:12px;margin:14px 0;border-radius:7px"><strong>'+esc(label)+'</strong><div style="margin-top:6px;line-height:1.5">'+esc(value).replace(/\n/g,'<br>')+'</div></div>';
 const htmlRows=rows.map(([label,value])=>'<tr><td style="padding:7px 12px 7px 0;color:#536477;vertical-align:top">'+esc(label)+'</td><td style="padding:7px 0;color:#142c43;font-weight:600">'+esc(value)+'</td></tr>').join('');
 const htmlContent='<div style="background:#f2f5f8;padding:16px 8px;font-family:Arial,sans-serif;color:#142c43"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #dce4ec;border-radius:12px;overflow:hidden"><div style="background:#142c43;color:#fff;padding:17px 20px;font-weight:bold;letter-spacing:.5px">VALLE AUTOMOTORES · AGENDA</div><div style="padding:20px"><h2 style="font-size:20px;margin:0 0 12px">'+esc(heading)+'</h2><table role="presentation" style="width:100%;font-size:15px;border-collapse:collapse">'+htmlRows+'</table>'+(notes?'<div style="background:#f2f5f8;padding:12px;margin:14px 0;border-radius:7px"><strong>Detalle / notas</strong><div style="margin-top:6px;line-height:1.5">'+esc(notes).replace(/\n/g,'<br>')+'</div></div>':'')+section('Notas del cliente',ctx.clientNotes||'Sin notas registradas')+section('Resumen del BOT / información comercial',ctx.summary||'Sin resumen registrado')+'<div style="margin-top:18px">'+(ctx.link!==agenda?'<a href="'+esc(ctx.link)+'" style="display:inline-block;background:#20577d;color:#fff;text-decoration:none;border-radius:7px;padding:12px 16px;font-weight:bold;margin-bottom:6px">Abrir conversación</a> ':'')+'<a href="'+agenda+'" style="display:inline-block;background:#20577d;color:#fff;text-decoration:none;border-radius:7px;padding:12px 16px;font-weight:bold">Abrir agenda</a> '+(wa?'<a href="'+wa+'" style="display:inline-block;background:#217044;color:#fff;text-decoration:none;border-radius:7px;padding:12px 16px;font-weight:bold;margin-top:6px">WhatsApp</a>':'')+'</div><p style="font-size:13px;color:#536477;margin-bottom:0">Una vez realizada la actividad, marcala como cumplida en el CRM.</p></div></div></div>';
 return {subject,textContent,htmlContent};
}

let lastAgendaRecovery=0;
async function processAgendaEmails(){
 const key=process.env.BREVO_API_KEY,sender=process.env.BREVO_SENDER_EMAIL;
 if(!key||!sender)throw new Error('Agenda email provider is not configured');
 const db=supabaseAdmin(),now=new Date().toISOString();
 if(Date.now()-lastAgendaRecovery>=60000){
 const {error:stale}=await db.from('agenda_email_outbox').update({status:'uncertain',last_error:'Worker interrupted during send'}).eq('status','sending').lt('claimed_at',new Date(Date.now()-300000).toISOString());
 if(stale)throw new Error('Agenda queue recovery unavailable');
 lastAgendaRecovery=Date.now();
 }
 const {data:jobs,error}=await db.from('agenda_email_outbox').select('*').eq('status','pending').lte('next_attempt_at',now).order('next_attempt_at').limit(10);
 if(error)throw new Error('Agenda email queue unavailable');
 const pending=jobs??[];
 for(let i=0;i<pending.length;i+=2)await Promise.all(pending.slice(i,i+2).map(async job=>{
  const {data:claimed,error:ce}=await db.from('agenda_email_outbox').update({status:'sending',claimed_at:now,attempts:job.attempts+1}).eq('notification_id',job.notification_id).eq('status','pending').select('notification_id').maybeSingle();
  if(ce)throw new Error('Agenda email claim failed');
  if(!claimed)return;
  const finish=async(fields:Record<string,unknown>)=>{
   const {error:e}=await db.from('agenda_email_outbox').update(fields).eq('notification_id',job.notification_id).eq('status','sending');
   if(e)throw new Error('Agenda email result write failed');
  };
  const retry=(stage:string,cause?:unknown)=>{
   const code=(cause as {code?:unknown}|null)?.code;
   const reason=stage+(typeof code==='string'&&/^[a-z0-9_]{2,40}$/i.test(code)?' ('+code+')':'');
   return job.attempts<4?{status:'pending',next_attempt_at:new Date(Date.now()+60000*2**job.attempts).toISOString(),last_error:reason}:{status:'failed',last_error:'Retry limit reached: '+reason};
  };
  let dispatching=false;
  try{
   const {data:profile,error:pe}=await db.from('profiles').select('email,full_name,account_role').eq('user_id',job.user_id).eq('account_id',job.account_id).maybeSingle();
   const {data:auth,error:ae}=await db.auth.admin.getUserById(job.user_id);
   const {data:task,error:te}=await db.from('advisor_tasks').select('title,kind,starts_at,client_name,client_phone,notes,contact_id,completed,email_alarm_fired_for').eq('id',job.task_id).eq('user_id',job.user_id).eq('account_id',job.account_id).maybeSingle();
   if(pe||ae||te){await finish(retry(pe?"Seller profile":ae?"Seller auth":"Task lookup",pe||ae||te));return;}
   const email=auth.user?.email;
   const starts=Date.parse(job.starts_at);
   if(!task||task.completed||Date.parse(task.starts_at)!==starts||(job.phase==='before'&&Date.now()>=starts)||Date.now()-starts>86400000||(job.phase==='due'&&task.email_alarm_fired_for&&Date.parse(task.email_alarm_fired_for)===starts)){await finish({status:'skipped',last_error:'Activity completed, rescheduled, expired or previously claimed'});return;}
   if(!profile?.email||!email||!auth.user?.email_confirmed_at||email.toLowerCase()!==profile.email.trim().toLowerCase()){await finish({status:'skipped',last_error:'No verified registered email'});return;}
   const cc:{email:string}[]=[];
   if(job.account_id===valleAccount&&profile.account_role==='agent'&&!supervisors.includes(job.user_id)){
    for(const id of supervisors){
     const {data:sp,error:se}=await db.from('profiles').select('email').eq('account_id',job.account_id).eq('user_id',id).maybeSingle();
     if(se){await finish(retry("Supervisor profile",se));return;}
     if(!sp?.email)continue;
     const {data:sa,error:sae}=await db.auth.admin.getUserById(id);
     if(sae){await finish(retry("Supervisor auth",sae));return;}
     const address=sa.user?.email;
     if(address&&sa.user?.email_confirmed_at&&address.toLowerCase()===sp.email.trim().toLowerCase()&&address.toLowerCase()!==email.toLowerCase()&&!cc.some(r=>r.email.toLowerCase()===address.toLowerCase()))cc.push({email:address});
    }
   }
   const context=await agendaContext(db,job,task,profile.full_name?.trim()||'Vendedor');
   const content=agendaEmailContent(task,job.phase,starts,context);
   dispatching=true;
   const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sender:{email:sender,name:process.env.BREVO_SENDER_NAME||'Valle Automotores'},to:[{email}],...(cc.length?{bcc:cc}:{}),...content}),signal:AbortSignal.timeout(15000)});
   if(response.ok){const result=await response.json().catch(()=>({}));await finish({status:'sent',sent_at:new Date().toISOString(),provider_id:result.messageId??null,last_error:null});}
   else if(response.status===429)await finish(retry('Brevo HTTP 429'));
   else await finish({status:response.status>=500?'uncertain':'failed',last_error:'Brevo HTTP '+response.status});
  }catch(cause){await finish(dispatching?{status:'uncertain',last_error:'Send outcome unknown'}:retry('Agenda preparation',cause));}
 }));
}
