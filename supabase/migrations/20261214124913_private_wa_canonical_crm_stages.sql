create or replace function public.private_wa_crm_stage_matches(p_inbox uuid)
returns jsonb language sql stable security definer set search_path='' as $$
with own as materialized (
 select i.account_id,i.user_id,i.linked_number,p.account_role
 from public.private_wa_inboxes i join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id
 where i.id=p_inbox and i.user_id=(select auth.uid())
), phones as materialized (
 select w.chat_id,regexp_replace(regexp_replace(coalesce(w.phone,''),'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2') phone
 from public.private_wa_chats w join own o on o.account_id=w.account_id and o.user_id=w.user_id and o.linked_number=w.linked_number
 where w.chat_id ~ '^[0-9]+@(c\.us|lid)$'
), candidates as (
 select ph.chat_id,ct.id contact_id,cv.id conversation_id,d.stage_id,s.name stage_name,s.color stage_color,d.stage_reviewed_at reviewed_at,d.pipeline_id,
 (o.account_role in ('owner','admin') or cv.assigned_agent_id=o.user_id) editable,
 count(*) over(partition by ph.chat_id) matches
 from phones ph cross join own o
 join public.contacts ct on ct.account_id=o.account_id and ph.phone=regexp_replace(regexp_replace(coalesce(ct.phone,''),'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2')
 left join lateral(select c.id,c.assigned_agent_id from public.conversations c where c.account_id=o.account_id and c.contact_id=ct.id order by c.last_message_at desc nulls last,c.created_at desc,c.id limit 1) cv on true
 left join lateral(select dd.stage_id,dd.pipeline_id,dd.stage_reviewed_at from public.deals dd where dd.account_id=o.account_id and dd.conversation_id=cv.id order by dd.created_at,dd.id limit 1) d on true
 left join public.pipeline_stages s on s.id=coalesce(d.stage_id,ct.sales_stage_id)
 where length(ph.phone) between 8 and 15
)
select coalesce(jsonb_agg(jsonb_build_object('chat_id',chat_id,'contact_id',case when editable then contact_id end,'conversation_id',case when editable then conversation_id end,'stage_id',stage_id,'stage_name',stage_name,'stage_color',stage_color,'reviewed_at',reviewed_at,'pipeline_id',case when editable then pipeline_id end,'editable',coalesce(editable,false))), '[]'::jsonb)
from candidates where matches=1 and conversation_id is not null and stage_id is not null;
$$;
revoke all on function public.private_wa_crm_stage_matches(uuid) from public,anon,authenticated;
grant execute on function public.private_wa_crm_stage_matches(uuid) to authenticated;

-- Repair only uniquely matched private chats, preserving canonical dates and all CRM stages.
with candidates as (
 select w.account_id,w.user_id,w.linked_number,w.chat_id,s.name,d.stage_reviewed_at,
 count(*) over(partition by w.account_id,w.user_id,w.linked_number,w.chat_id) matches
 from public.private_wa_chats w join public.contacts ct on ct.account_id=w.account_id
 and regexp_replace(regexp_replace(coalesce(ct.phone,''),'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2')=regexp_replace(regexp_replace(coalesce(w.phone,''),'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2')
 join public.conversations c on c.contact_id=ct.id and c.account_id=ct.account_id
 join lateral(select dd.stage_id,dd.stage_reviewed_at from public.deals dd where dd.conversation_id=c.id and dd.account_id=c.account_id order by dd.created_at,dd.id limit 1) d on true
 join public.pipeline_stages s on s.id=d.stage_id
 where w.chat_id ~ '^[0-9]+@(c\.us|lid)$' and length(regexp_replace(coalesce(w.phone,''),'[^0-9]','','g')) between 8 and 15
)
update public.private_wa_chats w set stage=c.name,stage_confirmed=true,stage_reviewed_at=c.stage_reviewed_at
from candidates c where c.matches=1 and (w.account_id,w.user_id,w.linked_number,w.chat_id)=(c.account_id,c.user_id,c.linked_number,c.chat_id)
and (w.stage,w.stage_confirmed,w.stage_reviewed_at) is distinct from (c.name,true,c.stage_reviewed_at)
and (not w.stage_confirmed or w.stage_reviewed_at<=c.stage_reviewed_at);
