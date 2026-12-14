create or replace function public.inbox_list_delta(p_account uuid,p_known jsonb default '{}'::jsonb,p_offset integer default 0,p_limit integer default 200)
returns jsonb language sql stable security invoker set search_path='' as $$
with me as materialized (
 select p.user_id,p.account_role from public.profiles p where p.user_id=(select auth.uid()) and p.account_id=p_account
), page as materialized (
 select c.* from public.conversations c cross join me
 where c.account_id=p_account and (me.account_role<>'agent' or c.assigned_agent_id=me.user_id)
 order by c.inbox_activity_at desc nulls last,c.id
 offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,200),1),500)
), data as materialized (
 select c.id,c.inbox_activity_at, to_jsonb(c)||jsonb_build_object('contact',case when ct.id is null then null else to_jsonb(ct)||jsonb_build_object('contact_tags',coalesce(t.tags,'[]'::jsonb)) end) as payload,
 d.stage_id,d.stage_reviewed_at
 from page c left join public.contacts ct on ct.id=c.contact_id and ct.account_id=c.account_id
 left join lateral (select jsonb_agg(jsonb_build_object('tags',to_jsonb(tg)) order by tg.id) as tags from public.contact_tags j join public.tags tg on tg.id=j.tag_id and tg.account_id=c.account_id where j.contact_id=ct.id) t on true
 left join lateral (select dd.stage_id,dd.stage_reviewed_at from public.deals dd where dd.conversation_id=c.id and dd.account_id=c.account_id order by dd.created_at,dd.id limit 1) d on true
), versions as materialized (select *,md5(payload::text) as version from data)
select jsonb_build_object(
 'manifest',coalesce(jsonb_agg(jsonb_build_object('id',id,'version',version) order by inbox_activity_at desc nulls last,id),'[]'::jsonb),
 'fresh',coalesce(jsonb_agg(payload order by inbox_activity_at desc nulls last,id) filter(where coalesce(p_known->>id::text,'')<>version),'[]'::jsonb),
 'stages',coalesce(jsonb_agg(jsonb_build_object('conversation_id',id,'stage_id',stage_id,'stage_reviewed_at',stage_reviewed_at)) filter(where stage_id is not null),'[]'::jsonb))
from versions
$$;
create or replace function public.inbox_message_delta(p_conversation uuid,p_limit integer default 100,p_known jsonb default '{}'::jsonb)
returns jsonb language sql stable security invoker set search_path='' as $$
with authorized as materialized (
 select c.id from public.conversations c join public.profiles p on p.account_id=c.account_id and p.user_id=(select auth.uid())
 where c.id=p_conversation and (p.account_role<>'agent' or c.assigned_agent_id=p.user_id)
), recent as materialized (
 select m.id,m.created_at,to_jsonb(m) payload from authorized a cross join lateral (
 select x.* from public.messages x where x.conversation_id=a.id order by x.created_at desc,x.id desc limit least(greatest(coalesce(p_limit,100),1),1000)
 ) m
), versions as materialized (select *,md5(payload::text) version from recent)
select jsonb_build_object('authorized',exists(select 1 from authorized),
'manifest',coalesce(jsonb_agg(jsonb_build_object('id',id,'version',version) order by created_at desc,id desc),'[]'::jsonb),
'fresh',coalesce(jsonb_agg(payload order by created_at desc,id desc) filter(where coalesce(p_known->>id::text,'')<>version),'[]'::jsonb))
from versions
$$;
revoke all on function public.inbox_list_delta(uuid,jsonb,integer,integer),public.inbox_message_delta(uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.inbox_list_delta(uuid,jsonb,integer,integer),public.inbox_message_delta(uuid,integer,jsonb) to authenticated;