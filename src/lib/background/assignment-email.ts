import { displayLocalPhone } from '@/lib/whatsapp/phone-utils';
import { formatBotSummary } from '@/lib/inbox/bot-summary';
import { supabaseAdmin } from '@/lib/flows/admin-client';

let lastAssignmentRecovery=0;
export async function processAssignmentEmails() {
  const key = process.env.BREVO_API_KEY;
  const sender = process.env.BREVO_SENDER_EMAIL;
  if (!key || !sender) return;
  const db = supabaseAdmin();
  const now = new Date().toISOString();
  // A process crash after sending is ambiguous: do not duplicate the email.
  if(Date.now()-lastAssignmentRecovery>=60000){
  const {error:recovery}=await db.from('assignment_email_outbox').update({status:'uncertain',last_error:'Worker interrupted during send'}).eq('status','sending').lt('claimed_at',new Date(Date.now()-300000).toISOString());
  if(!recovery)lastAssignmentRecovery=Date.now();
  else console.error('[assignment-email] queue recovery failed');
  }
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
      const {data:conv,error:ce}=await db.from('conversations').select('assigned_agent_id,contact_id').eq('id',job.conversation_id).eq('account_id',job.account_id).maybeSingle();
      if(pe||ce){await finish({status:'pending',next_attempt_at:new Date(Date.now()+60000).toISOString(),last_error:pe?'Seller profile lookup failed':'Conversation lookup failed'});continue;}
      if(!profile?.email || profile.account_role!=='agent' || !conv || conv.assigned_agent_id!==job.user_id){await finish({status:'skipped',last_error:'No current eligible recipient'});continue;}
      // Use the verified login address rather than user-editable profile data.
      const {data:auth,error:ae}=await db.auth.admin.getUserById(job.user_id);
      if(ae){await finish({status:'pending',next_attempt_at:new Date(Date.now()+60000).toISOString(),last_error:'Auth lookup failed'});continue;}
      const email=auth.user?.email;
      if(!email || !auth.user?.email_confirmed_at || email.toLowerCase()!==profile.email.trim().toLowerCase()){await finish({status:'skipped',last_error:'Unverified or mismatched registered email'});continue;}
      const {data:contact,error:contactError}=await db.from('contacts').select('name,phone,sales_info').eq('id',conv.contact_id).eq('account_id',job.account_id).maybeSingle();
      if(contactError || !contact){await finish({status:'pending',next_attempt_at:new Date(Date.now()+60000).toISOString(),last_error:'Contact lookup failed'});continue;}
      const clean=(value:string|null|undefined)=>(value||'').replace(/[\r\n\t]+/g,' ').trim().slice(0,160);
      const phone=displayLocalPhone(clean(contact.phone))||'No disponible';
      const rawName=clean(contact.name);
      const name=rawName && !/^\+?[\d\s()-]+$/.test(rawName)?rawName:'Sin nombre';
      const escapeHtml=(value:string)=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
      const [{data:flow,error:fe},{data:notes,error:ne},{data:alias,error:ale}]=await Promise.all([
        db.from('flow_runs').select('vars').eq('account_id',job.account_id).eq('conversation_id',job.conversation_id).order('started_at',{ascending:false}).limit(1).maybeSingle(),
        db.from('contact_notes').select('note_text').eq('account_id',job.account_id).eq('contact_id',conv.contact_id).order('created_at',{ascending:false}),
        db.from('contact_aliases').select('alias').eq('account_id',job.account_id).eq('contact_id',conv.contact_id).eq('user_id',job.user_id).maybeSingle()
      ]);
      if(fe||ne||ale){await finish({status:'pending',next_attempt_at:new Date(Date.now()+60000).toISOString(),last_error:'Client context lookup failed'});continue;}
      const summary=[contact.sales_info,formatBotSummary(flow?.vars)].filter(Boolean).join('\n\n');
      const clientNotes=(notes??[]).map(n=>String(n.note_text||'').startsWith('audio-note:')?'[Nota de audio disponible en CRM]':String(n.note_text||'')).filter(Boolean).join('\n\n');
      const clientName=clean(alias?.alias)||name;
      const detail=[['Vendedor',profile.full_name||'Vendedor'],['Asignación',new Date(job.created_at).toLocaleString('es-AR',{timeZone:'America/Argentina/Salta',hourCycle:'h23'})],['Resumen del BOT',summary],['Notas del cliente',clientNotes]].filter(([,v])=>v);
      const textDetail=detail.map(([k,v])=>k+': '+v).join('\n\n');
      const htmlDetail=detail.map(([k,v])=>'<p><strong>'+escapeHtml(k)+'</strong><br>'+escapeHtml(v).replace(/\n/g,'<br>')+'</p>').join('');
      const link='https://crm.valleautomotores.tech/inbox?c='+encodeURIComponent(job.conversation_id);
      const response=await fetch('https://api.brevo.com/v3/smtp/email',{
        method:'POST',headers:{'api-key':key,'Content-Type':'application/json',Accept:'application/json'},
        body:JSON.stringify({sender:{email:sender,name:process.env.BREVO_SENDER_NAME||'Valle Automotores'},to:[{email}],subject:'Nuevo cliente asignado: '+clientName+' · '+phone+' | Valle Automotores',textContent:'Cliente: '+clientName+'\nTeléfono: '+phone+'\n\n'+textDetail+'\n\nIngresá al CRM para comenzar el seguimiento: '+link,htmlContent:'<h2>Nuevo cliente asignado</h2><p><strong>Cliente:</strong> '+escapeHtml(clientName)+'<br><strong>Teléfono:</strong> '+escapeHtml(phone)+'</p>'+htmlDetail+'<p><a href="'+link+'">Abrir conversación en el CRM</a></p><p>Valle Automotores</p>'}),signal:AbortSignal.timeout(15000)
      });
      if(response.ok){const result=await response.json().catch(()=>({}));await finish({status:'sent',sent_at:new Date().toISOString(),provider_id:result.messageId??null,last_error:null});}
      else if(response.status===429 && job.attempts<5){await finish({status:'pending',next_attempt_at:new Date(Date.now()+60000*Math.pow(2,job.attempts)).toISOString(),last_error:'Brevo rate limit'});}
      else {await finish({status:response.status>=500?'uncertain':'failed',last_error:'Brevo HTTP '+response.status});}
    } catch {await finish({status:'uncertain',last_error:'Send outcome unknown'});}
  }
}
