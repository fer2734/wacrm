-- Quality follow-up for new general/API WhatsApp contacts only.
create table public.valle_quality_followup_settings (
 account_id uuid primary key,
 enabled_at timestamptz not null default now()
);
alter table public.valle_quality_followup_settings enable row level security;
revoke all on public.valle_quality_followup_settings from public,anon,authenticated;
grant select,insert,update,delete on public.valle_quality_followup_settings to service_role;

create table public.valle_quality_followup_outbox (
 account_id uuid not null,
 contact_id uuid not null,
 conversation_id uuid not null references public.conversations(id) on delete cascade,
 phase smallint not null check (phase in (1,2)),
 status text not null default 'sending' check (status in ('sending','sent','skipped','uncertain')),
 claimed_at timestamptz not null default now(),
 sent_at timestamptz,
 whatsapp_message_id text,
 primary key(account_id,contact_id,phase)
);
alter table public.valle_quality_followup_outbox enable row level security;
revoke all on public.valle_quality_followup_outbox from public,anon,authenticated;
grant select,insert,update on public.valle_quality_followup_outbox to service_role;

create or replace function public.valle_quality_followup_allowed(p_conversation uuid,p_phase integer)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists (
 select 1 from public.conversations c
 join public.valle_quality_followup_settings cfg on cfg.account_id=c.account_id
 join public.contacts ct on ct.id=c.contact_id and ct.account_id=c.account_id
 join public.whatsapp_config wa on wa.account_id=c.account_id and wa.status='connected'
 left join public.valle_quality_followup_outbox first_send
   on first_send.account_id=c.account_id and first_send.contact_id=c.contact_id and first_send.phase=1
 where c.id=p_conversation and p_phase in (1,2)
 and c.status in ('open','pending')
 and c.first_inbound_at>=cfg.enabled_at
 and c.first_inbound_at<=now()-interval '110 minutes'
 and c.first_inbound_at>now()-interval '23 hours 30 minutes'
 and c.last_inbound_at>now()-interval '23 hours 30 minutes'
 and c.last_inbound_at<=now()
 and (now() at time zone 'America/Argentina/Buenos_Aires')::time >= time '08:00'
 and (now() at time zone 'America/Argentina/Buenos_Aires')::time < time '22:00'
 and not exists(select 1 from public.conversation_archives a where a.account_id=c.account_id and a.conversation_id=c.id)
 and not exists(select 1 from public.pipeline_stages s where s.id=ct.sales_stage_id and
   (s.deal_status in ('won','lost') or lower(trim(s.name)) in ('no interesado','venta concretada','venta cerrada')))
 and not exists(select 1 from public.deals d join public.pipeline_stages s on s.id=d.stage_id
   where d.account_id=c.account_id and (d.conversation_id=c.id or (d.conversation_id is null and d.contact_id=c.contact_id))
   and (s.deal_status in ('won','lost') or lower(trim(s.name)) in ('no interesado','venta concretada','venta cerrada')))
 and not exists(select 1 from public.messages m
   where m.conversation_id=c.id and m.sender_type='customer' and m.created_at>=c.first_inbound_at
   and lower(trim(coalesce(m.content_text,''))) ~ '^(no me (escriban|contacten|molesten)|no (estoy|estamos) interesad[oa]s?|no (quiero|queremos) (recibir|más|mas)|baja|stop)([ .,!¡?¿]|$)')
 and (p_phase=1 or (
   first_send.status='sent' and first_send.sent_at<=now()-interval '6 hours'
   and c.last_inbound_at<first_send.claimed_at
   and exists(select 1 from public.messages m where m.conversation_id=c.id and m.message_id=first_send.whatsapp_message_id and m.status in ('sent','delivered','read'))
   and not exists (
     select 1 from public.messages m where m.conversation_id=c.id and m.sender_type='customer' and m.created_at>=first_send.claimed_at
   )
   and not exists (
     select 1 from public.private_wa_chats pc join public.private_wa_messages pm
       on (pm.account_id,pm.user_id,pm.linked_number,pm.chat_id)=(pc.account_id,pc.user_id,pc.linked_number,pc.chat_id)
     where pc.account_id=c.account_id and not pm.from_me and pm.sent_at>=first_send.claimed_at
       and pc.chat_id not like '%@g.us' and coalesce(ct.phone,'')<>''
       and regexp_replace(regexp_replace(coalesce(pc.phone,''),'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2') =
           regexp_replace(regexp_replace(ct.phone,'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2')
       and pm.kind not in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history')
   )
 ))
 );
$$;
revoke all on function public.valle_quality_followup_allowed(uuid,integer) from public,anon,authenticated;
grant execute on function public.valle_quality_followup_allowed(uuid,integer) to service_role;

create or replace function public.valle_claim_quality_followups()
returns table(account_id uuid,contact_id uuid,conversation_id uuid,user_id uuid,phase smallint)
language sql volatile security invoker set search_path='' as $$
 with candidates as (
 select c.account_id,c.contact_id,c.id as conversation_id,c.user_id,p.phase::smallint as phase
 from public.valle_quality_followup_settings cfg
 join public.conversations c on c.account_id=cfg.account_id and c.first_inbound_at>=cfg.enabled_at
 cross join (values (1),(2)) p(phase)
 where c.status in ('open','pending') and c.last_inbound_at>now()-interval '23 hours 30 minutes'
 and c.first_inbound_at between now()-interval '23 hours 30 minutes' and now()-interval '110 minutes'
 and not exists(select 1 from public.valle_quality_followup_outbox o
   where o.account_id=c.account_id and o.contact_id=c.contact_id and o.phase=p.phase)
 and public.valle_quality_followup_allowed(c.id,p.phase)
 order by c.first_inbound_at,p.phase limit 5
 ), claimed as (
 insert into public.valle_quality_followup_outbox(account_id,contact_id,conversation_id,phase)
 select x.account_id,x.contact_id,x.conversation_id,x.phase from candidates x
 on conflict on constraint valle_quality_followup_outbox_pkey do nothing
 returning valle_quality_followup_outbox.account_id,valle_quality_followup_outbox.contact_id,valle_quality_followup_outbox.conversation_id,valle_quality_followup_outbox.phase
 )
 select a.account_id,a.contact_id,a.conversation_id,x.user_id,a.phase
 from claimed a join candidates x using(account_id,contact_id,conversation_id,phase);
$$;
revoke all on function public.valle_claim_quality_followups() from public,anon,authenticated;
grant execute on function public.valle_claim_quality_followups() to service_role;
