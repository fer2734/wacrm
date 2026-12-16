import {supabaseAdmin} from '@/lib/flows/admin-client';
import {engineSendText} from '@/lib/flows/meta-send';
interface IdleRun {id:string;account_id:string;user_id:string;contact_id:string;conversation_id:string;vars:Record<string,unknown>}
export async function processIdleSalesRuns(){const db=supabaseAdmin();const {data,error}=await db.rpc('claim_idle_sales_runs');if(error)throw new Error(error.message);
 for(const run of (data??[]) as IdleRun[]){
  const {data:prior}=await db.from('flow_run_events').select('id').eq('flow_run_id',run.id).eq('event_type','timeout').contains('payload',{reason:'idle_after_reminder',notice_sent:true}).limit(1);
  let sent=!!prior?.length;
  try{if(!sent)await engineSendText({accountId:run.account_id,userId:run.user_id,contactId:run.contact_id,conversationId:run.conversation_id,stopWhenAssigned:true,text:'¡Gracias por comunicarte con Valle Automotores! Registramos tu consulta. Un asesor continuará la atención para ayudarte a encontrar una opción de financiación acorde a tu presupuesto. Puede escribirte desde otro número.'});sent=true}catch(error){console.error('[sales-followup] notification failed',error instanceof Error?error.message:'send failed')}
  const summary=['Flujo incompleto: sin respuesta durante 5 minutos. Pendiente de contacto comercial.',...Object.entries(run.vars??{}).filter(([key])=>key!=='initial_message').map(([key,value])=>`${key}: ${String(value)}`)].join('\n');
  const {data:assignedAgent,error:assignment}=await db.rpc('assign_next_sales_agent',{p_account_id:run.account_id,p_conversation_id:run.conversation_id,p_summary:summary});
  if(assignment){console.error('[sales-followup] assignment failed',assignment.message);await db.from('flow_runs').update({status:'active',ended_at:null,end_reason:'retry_idle_assignment'}).eq('id',run.id).eq('end_reason','idle_after_reminder');}
  if(!assignment&&!assignedAgent)await db.from('flow_runs').update({end_reason:'no_enabled_sales_agents'}).eq('id',run.id).eq('end_reason','idle_after_reminder');
  await db.from('flow_run_events').insert({flow_run_id:run.id,event_type:'timeout',payload:{reason:'idle_after_reminder',notice_sent:sent,assigned:!assignment&&!!assignedAgent,no_enabled_sales_agents:!assignment&&!assignedAgent}});
 }
 return (data??[]).length;
}
