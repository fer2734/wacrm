import { supabaseAdmin } from '@/lib/flows/admin-client';

export async function processAssignmentEmails() {
  const key = process.env.BREVO_API_KEY;
  const sender = process.env.BREVO_SENDER_EMAIL;
  if (!key || !sender) return;
  const db = supabaseAdmin();
  const now = new Date().toISOString();
  // A process crash after sending is ambiguous: do not duplicate the email.
  await db.from('assignment_email_outbox').update({status:'uncertain',last_error:'Worker interrupted during send'}).eq('status','sending').lt('claimed_at',new Date(Date.now()-300000).toISOString());
  const {data:jobs,error} = await db.from('assignment_email_outbox').select('*').eq('status','pending').lte('next_attempt_at',now).order('created_at').limit(10);
  if (error) throw new Error('Assignment email queue unavailable');
  for (const job of jobs ?? []) {
    const {data:claimed,error:claimError} = await db.from('assignment_email_outbox').update({status:'sending',claimed_at:now,attempts:job.attempts+1}).eq('id',job.id).eq('status','pending').select('id').maybeSingle();
    if (claimError || !claimed) continue;
    const finish = async (fields:Record<string,unknown>) => {
      const {error:e}=await db.from('assignment_email_outbox').update(fields).eq('id',job.id).eq('status','sending');
      if(e) console.error('[assignment-email] unable to persist result');
    };
    try {
      const {data:profile,error:pe}=await db.from('profiles').select('email,full_name,account_role').eq('user_id',job.user_id).eq('account_id',job.account_id).maybeSingle();
      const {data:conv,error:ce}=await db.from('conversations').select('assigned_agent_id').eq('id',job.conversation_id).eq('account_id',job.account_id).maybeSingle();
      if(pe||ce){await finish({status:'pending',next_attempt_at:new Date(Date.now()+60000).toISOString(),last_error:'Lookup failed'});continue;}
      if(!profile?.email || profile.account_role!=='agent' || conv?.assigned_agent_id!==job.user_id){await finish({status:'skipped',last_error:'No current eligible recipient'});continue;}
      // Use the verified login address rather than user-editable profile data.
      const {data:auth,error:ae}=await db.auth.admin.getUserById(job.user_id);
      if(ae){await finish({status:'pending',next_attempt_at:new Date(Date.now()+60000).toISOString(),last_error:'Auth lookup failed'});continue;}
      const email=auth.user?.email;
      if(!email || !auth.user?.email_confirmed_at || email.toLowerCase()!==profile.email.trim().toLowerCase()){await finish({status:'skipped',last_error:'Unverified or mismatched registered email'});continue;}
      const link='https://crm.valleautomotores.tech/inbox?c='+encodeURIComponent(job.conversation_id);
      const response=await fetch('https://api.brevo.com/v3/smtp/email',{
        method:'POST',headers:{'api-key':key,'Content-Type':'application/json',Accept:'application/json'},
        body:JSON.stringify({sender:{email:sender,name:process.env.BREVO_SENDER_NAME||'Valle Automotores'},to:[{email}],subject:'Nuevo cliente asignado | Valle Automotores',textContent:'Tenés una nueva consulta comercial asignada. Ingresá al CRM para ver los datos del cliente y comenzar el seguimiento: '+link,htmlContent:'<h2>Nuevo cliente asignado</h2><p>Tenés una nueva consulta comercial asignada. Ingresá al CRM para consultar los datos y comenzar el seguimiento.</p><p><a href="'+link+'">Abrir conversación en el CRM</a></p><p>Valle Automotores</p>'}),signal:AbortSignal.timeout(15000)
      });
      if(response.ok){const result=await response.json().catch(()=>({}));await finish({status:'sent',sent_at:new Date().toISOString(),provider_id:result.messageId??null,last_error:null});}
      else if(response.status===429 && job.attempts<5){await finish({status:'pending',next_attempt_at:new Date(Date.now()+60000*Math.pow(2,job.attempts)).toISOString(),last_error:'Brevo rate limit'});}
      else {await finish({status:response.status>=500?'uncertain':'failed',last_error:'Brevo HTTP '+response.status});}
    } catch {await finish({status:'uncertain',last_error:'Send outcome unknown'});}
  }
}
