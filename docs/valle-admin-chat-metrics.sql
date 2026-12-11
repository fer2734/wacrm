create or replace function public.valle_admin_chat_metrics(p_seller text default 'all',p_stage text default 'all',p_notes text default 'all',p_offset integer default 0)
returns jsonb language sql stable security invoker set search_path='' as $$
with me as (
 select p.account_id from public.profiles p where p.user_id=(select auth.uid()) and p.account_role in ('owner','admin') limit 1
), scoped as (
 select v.id,v.account_id,v.contact_id,v.assigned_agent_id seller,v.last_message_at,v.assigned_at,v.unread_count,
 coalesce(nullif(c.name,''),c.phone,'Sin nombre') name,c.phone,
 coalesce(s.id::text,'none') stage_id,coalesce(s.name,'Sin estado') stage_name
 from me join public.conversations v on v.account_id=me.account_id
 left join public.contacts c on c.id=v.contact_id and c.account_id=v.account_id
 left join lateral (select d.stage_id from public.deals d where d.account_id=v.account_id and (d.conversation_id=v.id or (d.conversation_id is null and d.contact_id=v.contact_id)) order by (d.conversation_id is not null) desc,d.created_at,d.id limit 1) d on true
 left join public.pipeline_stages s on s.id=coalesce(d.stage_id,c.sales_stage_id)
 where p_seller='all' or coalesce(v.assigned_agent_id::text,'none')=p_seller
), notes as (
 select n.contact_id,n.user_id,count(*) n,max(n.created_at) last_note
 from public.contact_notes n join me on n.account_id=me.account_id
 where exists(select 1 from scoped s where s.contact_id=n.contact_id and s.seller=n.user_id)
 group by 1,2
), base as (
 select s.*,coalesce(n.n,0) note_count,n.last_note,coalesce(p.full_name,case when s.seller is null then 'Sin asignar' else 'Usuario' end) seller_name
 from scoped s left join notes n on n.contact_id=s.contact_id and n.user_id=s.seller
 left join public.profiles p on p.user_id=s.seller and p.account_id=s.account_id
), stages as (
 select stage_id,stage_name,count(*) chats,count(*) filter(where note_count>0) with_notes,count(*) filter(where note_count=0) without_notes
 from base group by 1,2
), sellers as (
 select seller,seller_name,count(*) chats,count(*) filter(where note_count>0) with_notes,count(*) filter(where note_count=0) without_notes,count(*) filter(where stage_id='none') no_stage
 from base group by 1,2
), filtered as (
 select * from base where (p_stage='all' or stage_id=p_stage) and (p_notes='all' or (p_notes='with' and note_count>0) or (p_notes='without' and note_count=0))
), page as (
 select id,name,phone,seller_name,stage_name,note_count,last_note,last_message_at,assigned_at,unread_count from filtered order by last_message_at desc nulls last,id offset greatest(coalesce(p_offset,0),0) limit 30
)
select jsonb_build_object('total',(select count(*) from base),'with_notes',(select count(*) from base where note_count>0),'without_notes',(select count(*) from base where note_count=0),'no_stage',(select count(*) from base where stage_id='none'),'notes',(select coalesce(sum(n),0) from notes),'stages',coalesce((select jsonb_agg(to_jsonb(s) order by chats desc,stage_name) from stages s),'[]'::jsonb),'sellers',coalesce((select jsonb_agg(to_jsonb(s) order by chats desc,seller_name) from sellers s),'[]'::jsonb),'filtered_total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(p) order by last_message_at desc nulls last,id) from page p),'[]'::jsonb)) where exists(select 1 from me);
$$;
revoke all on function public.valle_admin_chat_metrics(text,text,text,integer) from public,anon;
grant execute on function public.valle_admin_chat_metrics(text,text,text,integer) to authenticated;