create or replace function public.valle_my_panel()
returns jsonb language sql stable security invoker set search_path='' as $$
with me as (
 select account_id,user_id from public.profiles where user_id=(select auth.uid()) and account_role::text in ('owner','admin','agent') limit 1
), dates as (
 select date_trunc('day',now() at time zone 'America/Argentina/Salta') at time zone 'America/Argentina/Salta' as day_start,
 date_trunc('month',now() at time zone 'America/Argentina/Salta') at time zone 'America/Argentina/Salta' as month_start,
 (date_trunc('month',now() at time zone 'America/Argentina/Salta')-interval '1 month') at time zone 'America/Argentina/Salta' as prev_month
), shared as (
 select cv.id,coalesce(nullif(regexp_replace(c.phone,'[^0-9]','','g'),''),c.id::text) phone,
 coalesce(cv.first_inbound_at,c.created_at) entry_at,
 cv.assigned_at,cv.created_at,cv.unread_count,
 coalesce(s.name,'Sin estado') stage,d.stage_reviewed_at,d.closed_at,
 exists(select 1 from public.conversation_archives ar where ar.account_id=cv.account_id and ar.user_id=me.user_id and ar.conversation_id=cv.id) archived
 from me join public.conversations cv on cv.account_id=me.account_id and cv.assigned_agent_id=me.user_id
 join public.contacts c on c.id=cv.contact_id and c.account_id=cv.account_id
 left join lateral (select x.stage_id,x.stage_reviewed_at,x.closed_at from public.deals x where x.account_id=cv.account_id and x.conversation_id=cv.id order by x.created_at,x.id limit 1) d on true
 left join public.pipeline_stages s on s.id=coalesce(d.stage_id,c.sales_stage_id)
), private_commercial as (
 select p.chat_id,coalesce(nullif(regexp_replace(p.phone,'[^0-9]','','g'),''),p.chat_id) phone,
 first_msg.sent_at entry_at,
 case when p.stage_confirmed then coalesce(p.stage,'Sin estado') else 'Sin estado' end stage,
 p.stage_reviewed_at,p.archived,p.unread_count
 from me join public.private_wa_chats p on p.account_id=me.account_id and p.user_id=me.user_id
 join public.private_wa_inboxes i on i.account_id=p.account_id and i.user_id=p.user_id and i.linked_number=p.linked_number
 left join lateral (select m.sent_at from public.private_wa_messages m where m.account_id=p.account_id and m.user_id=p.user_id and m.linked_number=p.linked_number and m.chat_id=p.chat_id and not m.from_me and m.sent_at is not null and coalesce(m.kind,'') not in ('protocol','notification','e2e_notification','ciphertext') order by m.sent_at limit 1) first_msg on true
 where (p.stage_confirmed or p.bot_state->>'status' is not null)
), combined as (
 select phone,entry_at,stage,stage_reviewed_at,archived,unread_count from shared
 union all
 select p.phone,p.entry_at,p.stage,p.stage_reviewed_at,p.archived,p.unread_count from private_commercial p
 where not exists(select 1 from shared s where regexp_replace(s.phone,'^549([0-9]{10})$','54\1')=regexp_replace(p.phone,'^549([0-9]{10})$','54\1'))
), unique_leads as (
 select regexp_replace(phone,'^549([0-9]{10})$','54\1') phone,min(entry_at) entry_at from combined group by 1
), task_counts as (
 select count(*) filter(where not completed and starts_at<now()) overdue,
 count(*) filter(where not completed and starts_at>=now() and starts_at<dates.day_start+interval '1 day') today,
 count(*) filter(where not completed and starts_at>=now() and starts_at<now()+interval '7 days') next_week
 from me join public.advisor_tasks t on t.account_id=me.account_id and t.user_id=me.user_id cross join dates
)
select jsonb_build_object(
 'today', (select count(*) from unique_leads,dates where entry_at>=day_start and entry_at<=now()),
 'last7',(select count(*) from unique_leads,dates where entry_at>=day_start-interval '6 days' and entry_at<=now()),
 'last30',(select count(*) from unique_leads,dates where entry_at>=day_start-interval '29 days' and entry_at<=now()),
 'month',(select count(*) from unique_leads,dates where entry_at>=month_start and entry_at<=now()),
 'previous',(select count(*) from unique_leads,dates where entry_at>=prev_month and entry_at<month_start),
 'no_stage',(select count(distinct phone) from combined where not archived and lower(trim(stage)) in ('sin estado','sin etapa','')),
 'review',(select count(distinct phone) from combined where not archived and stage_reviewed_at<=now()-interval '48 hours' and lower(trim(stage)) not in ('sin estado','sin etapa','','no interesado','venta cerrada','venta concretada','ganado','ganada','won')),
 'interested',(select count(distinct phone) from combined where not archived and lower(trim(stage))='interesado'),
 'near_close',(select count(distinct phone) from combined where not archived and lower(trim(stage)) in ('próximo a cierre','proximo a cierre')),
 'unread',(select count(distinct phone) from combined where not archived and unread_count>0),
 'overdue',(select overdue from task_counts),'agenda_today',(select today from task_counts),'next_week',(select next_week from task_counts),
 'active',(select count(distinct phone) from combined where not archived and lower(trim(stage)) not in ('no interesado','venta cerrada','venta concretada','ganado','ganada','won'))
) where exists(select 1 from me);
$$;
revoke all on function public.valle_my_panel() from public,anon;
grant execute on function public.valle_my_panel() to authenticated;
