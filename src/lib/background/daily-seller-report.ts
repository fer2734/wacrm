import {supabaseAdmin} from '@/lib/flows/admin-client';
const ACCOUNT='b16cd4cb-2330-444a-a97e-c4e11c2b104b';
const SUPERVISORS=['b64db5cb-ee07-41f0-89ca-6bd9e381bfb8','4e19cc62-ab46-449c-9235-4279c7c0d7b9'];
const TZ='America/Argentina/Salta';
type Task={starts_at:string;kind:string;title:string;client_name:string;client_phone:string;notes:string|null;completed_at?:string|null;category:string};
type Report={seller:string;date:string;through:string;generated_at:string;new_total:number;new_changed:number;new_unchanged:number;old_total:number;old_changed:number;old_unchanged:number;portfolio_total:number;completed_today:number;stages:{name:string;count:number}[];tasks:Task[]};
export function renderDailySellerReport(r:Report,test=false){
 const entities:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
 const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>(entities[c]||c));
 const date=(v:string)=>v.split('-').reverse().join('/');
 const stamp=(v:string)=>new Date(v).toLocaleString('es-AR',{timeZone:TZ,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
 const phone=(v:string)=>v.replace(/\D/g,'').replace(/^(549|54)([0-9]{10})$/,'$2');
 const kinds:Record<string,string>={call:'Llamada',interview:'Entrevista presencial',video:'Videollamada',task:'Tarea'};
 const groups=[{label:'Cumplidas de hoy (agendadas para hoy)',key:'completed_today'},{label:'Agendas anteriores cumplidas hoy',key:'completed_previous_today'},{label:'Cumplidas de días anteriores (historial)',key:'completed_previous'},{label:'Cumplidas anticipadamente',key:'completed_early'},{label:'Pendientes de hoy (aún no vencidos)',key:'today_pending'},{label:'Atrasados de hoy',key:'today_overdue'},{label:'Atrasados de días anteriores',key:'overdue'},{label:'Próximos días hasta el viernes '+date(r.through),key:'upcoming'}];
 const rows=[['Clientes nuevos asignados hoy',r.new_total],['Nuevos con cambio de etapa',r.new_changed],['Nuevos sin cambio de etapa',r.new_unchanged],['Clientes anteriores en cartera',r.old_total],['Anteriores con cambio de etapa hoy',r.old_changed],['Anteriores sin cambio de etapa hoy',r.old_unchanged]];
 const row=(label:string,value:unknown)=>'<tr><td style="padding:9px 8px;border-bottom:1px solid #e2e8f0">'+esc(label)+'</td><td style="text-align:right;padding:9px 8px;border-bottom:1px solid #e2e8f0;font-weight:700">'+esc(value)+'</td></tr>';
 const table=(body:string)=>'<table style="width:100%;border-collapse:collapse;font-size:14px">'+body+'</table>';
 const completion=(t:Task)=>t.category.startsWith('completed_')?(t.completed_at?'Cumplida: '+stamp(t.completed_at):'Cumplida · fecha de cierre no registrada'):'';
 const taskText=(t:Task)=>['Agendada: '+stamp(t.starts_at),kinds[t.kind]||t.kind,t.title,t.client_name,phone(t.client_phone),t.notes,completion(t)].filter(Boolean).join(' · ');
 const agendaHtml=groups.map(g=>{const tasks=r.tasks.filter(t=>t.category===g.key);return '<h3 style="font-size:15px;margin:18px 0 8px">'+esc(g.label)+' ('+tasks.length+')</h3>'+(tasks.length?tasks.map(t=>'<div style="border:1px solid #dbe4ec;border-radius:8px;padding:10px;margin:6px 0"><b>'+esc(stamp(t.starts_at))+' · '+esc(kinds[t.kind]||t.kind)+'</b><br>'+esc(t.client_name||t.title||'Actividad')+(t.client_phone?' · '+esc(phone(t.client_phone)):'')+(t.title&&t.client_name?'<br>'+esc(t.title):'')+(t.notes?'<br><span style="color:#475569;white-space:pre-wrap">'+esc(t.notes)+'</span>':'')+(completion(t)?'<br><span style="color:#15803d;font-weight:bold">'+esc(completion(t))+'</span>':'')+'</div>').join(''):'<p style="color:#64748b">Sin actividades</p>')}).join('');
 const subject=(test?'[PRUEBA] ':'')+'Resumen comercial diario | '+r.seller+' | '+date(r.date);
 const note='Clientes asignados a tu cartera comercial del CRM; se excluyen chats archivados del stock actual. Se cuentan clientes únicos y cambios reales de etapa, no la creación automática en Nuevo. Las asignaciones del día incluyen derivaciones recibidas; la cartera actual puede ser distinta.';
 const textContent=[subject,'Corte: '+stamp(r.generated_at),'','GESTIÓN COMERCIAL',...rows.map(([k,v])=>k+': '+v),'','CARTERA ACTUAL: '+r.portfolio_total,...r.stages.map(s=>s.name+': '+s.count),'','AGENDA — Agendadas para hoy y cumplidas: '+r.completed_today,...groups.flatMap(g=>{const tasks=r.tasks.filter(t=>t.category===g.key);return ['',g.label+' ('+tasks.length+')',...(tasks.length?tasks.map(taskText):['Sin actividades'])]}),'',note,'CRM: https://crm.valleautomotores.tech/agenda'].join('\n');
 const htmlContent='<div style="background:#f1f5f9;padding:20px 8px;font-family:Arial,sans-serif;color:#142c43"><div style="max-width:620px;margin:auto;background:white;border-radius:12px;overflow:hidden;border:1px solid #dbe4ec"><div style="background:#142c43;color:white;padding:20px"><small>VALLE AUTOMOTORES · PANEL COMERCIAL</small><h1 style="margin:8px 0;font-size:24px">Resumen diario'+(test?' · PRUEBA':'')+'</h1><b>'+esc(r.seller)+'</b> · '+esc(date(r.date))+'<br><small>Corte: '+esc(stamp(r.generated_at))+'</small></div><div style="padding:20px"><h2 style="font-size:18px">Gestión comercial del día</h2>'+table(rows.map(([k,v])=>row(String(k),v)).join(''))+'<h2 style="font-size:18px;margin-top:25px">Cartera actual · '+r.portfolio_total+' clientes</h2>'+table(r.stages.map(s=>row(s.name,s.count)).join(''))+'<h2 style="font-size:18px;margin-top:25px">Agenda individual</h2><p>Actividades agendadas para hoy y cumplidas: <b>'+r.completed_today+'</b></p>'+agendaHtml+'<p style="font-size:12px;color:#64748b;margin-top:24px">'+esc(note)+'</p><a href="https://crm.valleautomotores.tech/agenda" style="background:#20577d;color:white;text-decoration:none;padding:12px 18px;border-radius:7px;display:inline-block">Abrir agenda del CRM</a></div></div></div>';
 return {subject,textContent,htmlContent};
}
let lastMinute='';
export async function processDailySellerReports(){
 const now=new Date(), local=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const get=(type:string)=>local.find(p=>p.type===type)?.value||'';
 const reportDate=get('year')+'-'+get('month')+'-'+get('day'),hour=Number(get('hour')),minute=reportDate+' '+get('hour')+':'+get('minute');
 if(hour<21||hour>23||lastMinute===minute)return;
 lastMinute=minute;
 const key=process.env.BREVO_API_KEY,sender=process.env.BREVO_SENDER_EMAIL;
 if(!key||!sender)throw new Error('Daily report mail provider unavailable');
 const db=supabaseAdmin();
 const {data:roster,error}=await db.from('profiles').select('user_id,email,full_name').eq('account_id',ACCOUNT).eq('account_role','agent');
 if(error)throw error;
 const verified=new Map<string,string>();
 for(const p of roster||[]){
  const {data,error:e}=await db.auth.admin.getUserById(p.user_id);
  if(e)throw e;
  const address=data.user?.email;
  if(address&&data.user?.email_confirmed_at&&address.toLowerCase()===p.email?.trim().toLowerCase())verified.set(p.user_id,address);
 }
 for(const p of roster||[]){
  const email=verified.get(p.user_id);if(!email)continue;
  const {data:existing,error:lookup}=await db.from('daily_seller_report_delivery').select('status').eq('account_id',ACCOUNT).eq('user_id',p.user_id).eq('report_date',reportDate).maybeSingle();
  if(lookup)throw lookup;if(existing)continue;
  const {data:report,error:re}=await db.rpc('valle_daily_seller_report',{p_user:p.user_id,p_now:now.toISOString()});
  if(re||!report){console.error('[daily-report] report lookup failed',p.user_id);continue;}
  const {error:claim}=await db.from('daily_seller_report_delivery').insert({account_id:ACCOUNT,user_id:p.user_id,report_date:reportDate});
  if(claim){if(claim.code==='23505')continue;throw claim;}
  const finish=async(fields:Record<string,unknown>)=>{const {error:e}=await db.from('daily_seller_report_delivery').update(fields).eq('account_id',ACCOUNT).eq('user_id',p.user_id).eq('report_date',reportDate).eq('status','sending');if(e)console.error('[daily-report] result persistence failed')};
  const cc=SUPERVISORS.includes(p.user_id)?[]:[...new Set(SUPERVISORS.map(id=>verified.get(id)).filter((a):a is string=>!!a&&a.toLowerCase()!==email.toLowerCase()))].map(email=>({email}));
  try{
   const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sender:{email:sender,name:process.env.BREVO_SENDER_NAME||'Valle Automotores'},to:[{email}],...(cc.length?{cc}:{}),...renderDailySellerReport(report as Report)}),signal:AbortSignal.timeout(15000)});
   if(response.ok){const result=await response.json().catch(()=>({}));await finish({status:'sent',sent_at:new Date().toISOString(),provider_id:result.messageId??null});}
   else await finish({status:response.status>=500?'uncertain':'failed',last_error:'Brevo HTTP '+response.status});
  }catch{await finish({status:'uncertain',last_error:'Send outcome unknown'});}
 }
}
