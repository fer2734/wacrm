import {supabaseAdmin} from '@/lib/flows/admin-client';
import {engineSendText,engineSendInteractiveButtons,engineSendInteractiveList} from '@/lib/flows/meta-send';
interface IdleRun {current_node_key?:string;id:string;account_id:string;user_id:string;contact_id:string;conversation_id:string;vars:Record<string,unknown>;last_prompt_message_id:string;idle_reminder_claimed_at:string;idle_reminder_sent_at:string|null;transition_seq:number;idle_reminder_seq:number;ended_at:string}
function reminderText(run:IdleRun,original:string):string{
 const key=run.current_node_key??'';
 if(key==='auto_marca'||key==='camioneta_marca'||key==='moto_marca')return '¿Todavía no decidiste la marca? No hay problema. Podemos ayudarte a elegir según tu presupuesto. Decinos qué marca te interesa o respondé NO LO SÉ.';
 if(key==='auto_modelo'||key==='camioneta_modelo')return 'No hace falta que tengas un modelo definido. Decinos cuál te interesa o respondé NO LO SÉ y seguimos con tu presupuesto.';
 if(key==='auto_anios'||key==='camioneta_anios')return 'Si no tenés un año definido, no hay problema. ¿Buscás un 0 km, un usado de algún año en particular o te da igual? Podés responder NO LO SÉ.';
 if(key==='cuota')return 'Podemos orientarte según lo que puedas pagar, sin compromiso. ¿Qué importe mensual te quedaría cómodo?';
 if(key==='vehicle')return '¿Qué vehículo te interesa financiar? Elegí una opción para continuar.';
 return '¿Seguimos? Con este dato podemos orientarte mejor.\n\n'+original;
}
async function processReminders(){
 const db=supabaseAdmin();const {data,error}=await db.rpc('claim_sales_idle_reminders');if(error)throw new Error(error.message);
 for(const run of (data??[]) as IdleRun[]){
  try{
   const {data:prompt,error:pe}=await db.from('messages').select('content_type,content_text,interactive_payload').eq('id',run.last_prompt_message_id).eq('conversation_id',run.conversation_id).maybeSingle();
   if(pe||!prompt)throw new Error('Pending question unavailable');
   const {data:current,error:ce}=await db.rpc('sales_idle_reminder_current',{p_run:run.id,p_claim:run.idle_reminder_claimed_at});
   if(ce)throw new Error(ce.message);if(!current)continue;
   const common={accountId:run.account_id,userId:run.user_id,contactId:run.contact_id,conversationId:run.conversation_id,stopWhenAssigned:true};
   const p=prompt.interactive_payload;
   if(prompt.content_type==='interactive'&&p?.kind==='buttons')await engineSendInteractiveButtons({...common,bodyText:reminderText(run,p.body).slice(0,1024),headerText:p.header,footerText:p.footer,buttons:p.buttons});
   else if(prompt.content_type==='interactive'&&p?.kind==='list')await engineSendInteractiveList({...common,bodyText:reminderText(run,p.body).slice(0,1024),headerText:p.header,footerText:p.footer,buttonLabel:p.button_label,sections:p.sections});
   else if(prompt.content_type==='text'&&prompt.content_text)await engineSendText({...common,text:reminderText(run,prompt.content_text)});
   else throw new Error('Unsupported pending prompt');
   const {error:saveError}=await db.from('flow_runs').update({idle_reminder_sent_at:new Date().toISOString()}).eq('id',run.id).eq('status','active').eq('transition_seq',run.transition_seq).eq('idle_reminder_claimed_at',run.idle_reminder_claimed_at);
   if(saveError)throw new Error(saveError.message);
  }catch(error){console.error('[sales-followup] reminder failed',error instanceof Error?error.message:'send failed');}
 }
}
export async function processIdleSalesRuns(){await processReminders();const db=supabaseAdmin();const {data,error}=await db.rpc('claim_idle_sales_runs');if(error)throw new Error(error.message);
 for(const run of (data??[]) as IdleRun[]){
  const {data:prior}=await db.from('flow_run_events').select('id').eq('flow_run_id',run.id).eq('event_type','timeout').contains('payload',{reason:'idle_after_reminder',notice_sent:true}).limit(1);
  let sent=!!prior?.length;
  try{if(!sent)await engineSendText({accountId:run.account_id,userId:run.user_id,contactId:run.contact_id,conversationId:run.conversation_id,stopWhenAssigned:true,text:'¡Gracias por comunicarte con Valle Automotores! Registramos tu consulta. Un asesor continuará la atención para ayudarte a encontrar una opción de financiación acorde a tu presupuesto. Puede escribirte desde otro número.'});sent=true}catch(error){console.error('[sales-followup] notification failed',error instanceof Error?error.message:'send failed')}
  const summary=['Flujo incompleto: sin respuesta después del recordatorio de 5 minutos y el plazo de 10 minutos. Pendiente de contacto comercial.',...Object.entries(run.vars??{}).filter(([key])=>key!=='initial_message').map(([key,value])=>`${key}: ${String(value)}`)].join('\n');
  const {data:assignedAgent,error:assignment}=await db.rpc('assign_next_sales_agent',{p_account_id:run.account_id,p_conversation_id:run.conversation_id,p_summary:summary});
  if(assignment){console.error('[sales-followup] assignment failed',assignment.message);await db.from('flow_runs').update({status:'active',ended_at:null,end_reason:'retry_idle_assignment'}).eq('id',run.id).eq('end_reason','idle_after_reminder');}
  if(!assignment&&!assignedAgent)await db.from('flow_runs').update({end_reason:'no_enabled_sales_agents'}).eq('id',run.id).eq('end_reason','idle_after_reminder');
  await db.from('flow_run_events').insert({flow_run_id:run.id,event_type:'timeout',payload:{reason:'idle_after_reminder',notice_sent:sent,assigned:!assignment&&!!assignedAgent,no_enabled_sales_agents:!assignment&&!assignedAgent}});
 }
 return (data??[]).length;
}
