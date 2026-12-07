create or replace function public.sales_idle_resume_allowed(p_run uuid,p_account uuid,p_conversation uuid)
returns boolean language sql stable security invoker set search_path=public as $$
 select exists (
  select 1 from flow_runs r join flows f on f.id=r.flow_id and f.account_id=r.account_id
  join conversations c on c.id=r.conversation_id and c.account_id=r.account_id
  join contacts ct on ct.id=r.contact_id and ct.account_id=r.account_id
  where r.id=p_run and r.account_id=p_account and r.conversation_id=p_conversation
   and f.status='active' and f.trigger_config->>'sales_intake'='true'
   and c.assigned_agent_id is not null and c.ai_autoreply_disabled and c.status<>'closed'
   and ((r.status='handed_off' and r.end_reason='idle_after_reminder' and r.ended_at>now()-interval '24 hours')
        or (r.status='active' and r.end_reason='idle_resumed' and r.last_advanced_at>now()-interval '24 hours'))
   and not exists(select 1 from flow_runs newer where newer.account_id=r.account_id and newer.contact_id=r.contact_id and newer.started_at>r.started_at)
   and not exists(select 1 from messages m where m.conversation_id=c.id and m.sender_type='agent' and m.created_at>=r.started_at)
   and not exists(select 1 from deals d join pipeline_stages s on s.id=d.stage_id where d.account_id=r.account_id and d.conversation_id=c.id and lower(trim(s.name)) in ('ganado','ganada','won','venta cerrada','venta concretada','no interesado'))
   and not exists(select 1 from private_wa_chats pc join private_wa_messages pm on pm.account_id=pc.account_id and pm.user_id=pc.user_id and pm.linked_number=pc.linked_number and pm.chat_id=pc.chat_id
    where pc.account_id=r.account_id and pc.user_id=c.assigned_agent_id and pm.from_me and pm.sent_at>=r.started_at and ct.phone<>'' and regexp_replace(regexp_replace(coalesce(pc.phone,''),'\D','','g'),'^549','54')=regexp_replace(regexp_replace(ct.phone,'\D','','g'),'^549','54'))
 );
$$;
revoke all on function public.sales_idle_resume_allowed(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.sales_idle_resume_allowed(uuid,uuid,uuid) to service_role;
create or replace function public.resume_idle_sales_run(p_run uuid,p_account uuid,p_conversation uuid)
returns setof public.flow_runs language sql security invoker set search_path=public as $$
 update flow_runs r set status='active',ended_at=null,end_reason='idle_resumed',last_advanced_at=now(),reprompt_count=0,
 idle_reminder_basis=null,idle_reminder_claimed_at=null,idle_reminder_sent_at=null,idle_reminder_seq=null
 where r.id=p_run and r.account_id=p_account and r.conversation_id=p_conversation
 and r.status='handed_off' and r.end_reason='idle_after_reminder'
 and sales_idle_resume_allowed(p_run,p_account,p_conversation)
 returning r.*;
$$;
revoke all on function public.resume_idle_sales_run(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.resume_idle_sales_run(uuid,uuid,uuid) to service_role;
