-- Review and apply as an additive migration before enabling dispatch.
-- No existing table, chat, session, or message is modified.
create table if not exists public.valle_push_keys (
 id integer primary key check(id=1),
 public_key text not null, private_key text not null
);
create table if not exists public.valle_push_devices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 account_id uuid not null,
 endpoint text not null unique check(length(endpoint)<=2048),
 p256dh text not null, auth_key text not null,
 enabled_at timestamptz not null default now()
);
create index if not exists valle_push_devices_recipient_idx on public.valle_push_devices(account_id,user_id);
create table if not exists public.valle_push_deliveries (
 device_id uuid not null references public.valle_push_devices(id) on delete cascade,
 event_key text not null,
 event_type text not null check(event_type in ('conversation_assigned','client_transferred','followup_due','agenda_reminder','internal_message','whatsapp_disconnected','bot_error')),
 status text not null default 'sending' check(status in ('sending','sent','failed','uncertain')),
 claimed_at timestamptz not null default now(),
 primary key(device_id,event_key)
);
create index if not exists valle_push_deliveries_recent_idx on public.valle_push_deliveries(device_id,event_type,claimed_at desc);
alter table public.valle_push_keys enable row level security;
alter table public.valle_push_devices enable row level security;
alter table public.valle_push_deliveries enable row level security;
revoke all on public.valle_push_keys,public.valle_push_devices,public.valle_push_deliveries from public,anon,authenticated;
grant select,insert,update,delete on public.valle_push_keys,public.valle_push_devices,public.valle_push_deliveries to service_role;

create or replace function public.valle_push_candidates()
returns table(device_id uuid,event_key text,event_type text,title text,body text,url text)
language sql security invoker set search_path='' as $$
with eligible as (
 select d.id,d.account_id,d.user_id,d.enabled_at,p.account_role::text as role
 from public.valle_push_devices d join public.profiles p on p.account_id=d.account_id and p.user_id=d.user_id
 where p.account_role::text in ('owner','admin','agent')
), events as (
 select e.id device_id,'notification:'||n.id event_key,
 case when n.type='agenda_reminder' then 'agenda_reminder' when n.actor_user_id is not null then 'client_transferred' else 'conversation_assigned' end event_type,
 case when n.type='agenda_reminder' then 'Recordatorio de agenda' when n.actor_user_id is not null then 'Cliente derivado' else 'Nuevo cliente asignado' end title,
 case when n.type='agenda_reminder' then n.title||' · '||coalesce(n.body,'') else coalesce(nullif(c.name,''),'Cliente')||' · '||coalesce(c.phone,'') end body,
 case when n.type='agenda_reminder' then '/agenda' else '/inbox?c='||n.conversation_id end url
 from eligible e join public.notifications n on n.account_id=e.account_id and n.user_id=e.user_id
 left join public.conversations cv on cv.id=n.conversation_id and cv.account_id=e.account_id
 left join public.contacts c on c.id=n.contact_id and c.account_id=e.account_id
 left join public.advisor_tasks a on a.id=n.agenda_task_id and a.user_id=e.user_id and a.account_id=e.account_id
 where n.created_at>=greatest(e.enabled_at,now()-interval '10 minutes') and n.read_at is null
 and ((n.type='conversation_assigned' and cv.assigned_agent_id=e.user_id) or
 (n.type='agenda_reminder' and a.completed=false and a.starts_at=n.agenda_starts_at and n.agenda_phase='due'))
 union all
 select e.id,'internal:'||m.id,'internal_message','Nuevo mensaje interno','Tenés un mensaje del equipo de Valle.','/chat-interno'
 from eligible e join public.internal_chat_messages m on m.account_id=e.account_id and m.recipient_id=e.user_id
 where m.sender_id<>e.user_id and m.created_at>=greatest(e.enabled_at,now()-interval '10 minutes')
 union all
 select e.id,'health:'||h.inbox_id||':'||case when h.state='connected' then 'stale:'||extract(epoch from h.last_seen_at)::bigint else h.outage_count::text end,'whatsapp_disconnected',case when h.state='connected' then 'WhatsApp sin verificación' else 'WhatsApp desconectado' end,
 case when e.user_id=i.user_id then 'Tu conexión de WhatsApp requiere atención.' else 'Una conexión de WhatsApp requiere revisión.' end,
 case when e.user_id=i.user_id then '/private-whatsapp' else '/notifications' end
 from eligible e join public.private_wa_inboxes i on i.account_id=e.account_id and (i.user_id=e.user_id or e.role in ('owner','admin'))
 join public.private_wa_health h on h.inbox_id=i.id
 where (h.state in ('reconnecting','requires_link') and h.outage_since<=now()-interval '2 minutes') or (h.state='connected' and h.last_seen_at<=now()-interval '5 minutes')
 union all
 select e.id,'bot:'||f.id,'bot_error','Error del BOT','Se detectó un error del flujo comercial. Revisá el sistema.','/notifications'
 from eligible e join public.flow_runs r on r.account_id=e.account_id
 join public.flow_run_events f on f.flow_run_id=r.id
 where e.role in ('owner','admin') and f.event_type='error' and f.created_at>=greatest(e.enabled_at,now()-interval '10 minutes')
 union all
 select e.id,'followup:'||to_char(now() at time zone 'America/Argentina/Salta','YYYY-MM-DD'),'followup_due','Seguimiento pendiente',
 'Tenés '||counts.n||' conversaciones sin estado o pendientes de revisión.','/mi-panel'
 from eligible e cross join lateral (
 select (
 (select count(distinct cv.id) from public.conversations cv
 join public.contacts c on c.id=cv.contact_id and c.account_id=cv.account_id
 left join lateral (select d.stage_id,d.stage_reviewed_at from public.deals d where d.conversation_id=cv.id and d.account_id=cv.account_id order by d.created_at,d.id limit 1) d on true
 left join public.pipeline_stages s on s.id=coalesce(d.stage_id,c.sales_stage_id)
 where cv.account_id=e.account_id and cv.assigned_agent_id=e.user_id
 and (lower(trim(coalesce(s.name,'Sin estado'))) in ('sin estado','sin etapa','') or
 (d.stage_reviewed_at<=now()-interval '48 hours' and lower(trim(s.name)) not in ('no interesado','venta cerrada','venta concretada','ganado','ganada','won')))
 and not exists(select 1 from public.conversation_archives ar where ar.account_id=e.account_id and ar.user_id=e.user_id and ar.conversation_id=cv.id))
 +
 (select count(*) from public.private_wa_chats p
 join public.private_wa_inboxes i on i.account_id=p.account_id and i.user_id=p.user_id and i.linked_number=p.linked_number
 where p.account_id=e.account_id and p.user_id=e.user_id and not p.archived
 and (p.stage_confirmed or p.bot_state->>'status' is not null)
 and (not p.stage_confirmed or lower(trim(coalesce(p.stage,'Sin estado'))) in ('sin estado','sin etapa','') or
 (p.stage_reviewed_at<=now()-interval '48 hours' and lower(trim(p.stage)) not in ('no interesado','venta cerrada','venta concretada','ganado','ganada','won'))))
 ) n
 ) counts where counts.n>0
 and (now() at time zone 'America/Argentina/Salta')::time >= time '09:05' and (now() at time zone 'America/Argentina/Salta')::time < time '09:20'
)
select ev.device_id,ev.event_key,ev.event_type,left(ev.title,100),left(ev.body,250),ev.url
from events ev
where not exists(select 1 from public.valle_push_deliveries d where d.device_id=ev.device_id and d.event_key=ev.event_key)
limit 40;
$$;
revoke all on function public.valle_push_candidates() from public,anon,authenticated;
grant execute on function public.valle_push_candidates() to service_role;

-- Required read-only backend grants for the SECURITY INVOKER event selector.
grant select (id,account_id,user_id,type,actor_user_id,body,title,conversation_id,contact_id,agenda_task_id,agenda_starts_at,agenda_phase,created_at,read_at) on public.notifications to service_role;
grant select (id,user_id,account_id,completed,starts_at) on public.advisor_tasks to service_role;
grant select (id,account_id,recipient_id,sender_id,created_at) on public.internal_chat_messages to service_role;
grant select (id,name) on public.pipeline_stages to service_role;
grant select (account_id,user_id,conversation_id) on public.conversation_archives to service_role;

create or replace function public.dispatch_agenda_reminders()
returns void language sql set search_path='' as $$
 with eligible as (
 select t.* from public.advisor_tasks t
 where not t.completed and t.starts_at>=greatest(timestamptz '2026-12-09 15:33:39+00',now()-interval '24 hours') and t.starts_at<=now()
 and exists(select 1 from public.profiles pr where pr.user_id=t.user_id and pr.account_id=t.account_id)
 ), created as (
 insert into public.notifications(account_id,user_id,type,title,body,agenda_task_id,agenda_starts_at,agenda_phase,browser_fired_at)
 select account_id,user_id,'agenda_reminder','Actividad agendada: '||left(title,180),
 to_char(starts_at at time zone 'America/Argentina/Salta','DD/MM/YYYY HH24:MI'),id,starts_at,'due',case when alarm_fired_for=starts_at then now() end
 from eligible on conflict(agenda_task_id,agenda_starts_at,agenda_phase) do nothing
 returning id,account_id,user_id,agenda_task_id,agenda_starts_at,agenda_phase
 )
 insert into public.agenda_email_outbox(notification_id,task_id,account_id,user_id,starts_at,phase,status)
 select c.id,c.agenda_task_id,c.account_id,c.user_id,c.agenda_starts_at,c.agenda_phase,case when t.email_alarm_fired_for=t.starts_at then 'skipped' else 'pending' end
 from created c join public.advisor_tasks t on t.id=c.agenda_task_id on conflict do nothing;
$$;
update public.agenda_email_outbox set status='skipped',last_error='Advance reminders disabled' where phase='before' and status='pending';
