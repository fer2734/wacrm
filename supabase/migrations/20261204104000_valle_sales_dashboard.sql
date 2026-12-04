-- Commercial overview. Only aggregate data; personal agenda notes remain private.
create or replace function public.valle_sales_dashboard(p_start timestamptz,p_end timestamptz)
returns jsonb language sql stable security definer set search_path='' as $$
with me as (
 select account_id,user_id,account_role from public.profiles where user_id=(select auth.uid()) limit 1
), roster as (
 select p.user_id,p.id,coalesce(nullif(p.full_name,''),'Usuario') name from public.profiles p join me on p.account_id=me.account_id
 where p.account_role in ('owner','admin','agent') and (me.account_role in ('owner','admin') or p.user_id=me.user_id)
), stage_catalog as (
 select s.id,s.name,s.color,s.position,s.deal_status from public.pipeline_stages s join public.pipelines p on p.id=s.pipeline_id join me on p.account_id=me.account_id
), base as (
 select c.id, c.created_at,coalesce(cv.assigned_agent_id,pr.user_id) seller,
 coalesce(d.stage_id,c.sales_stage_id) stage_id,d.closed_at
 from public.contacts c join me on c.account_id=me.account_id
 left join lateral (select v.id,v.assigned_agent_id from public.conversations v where v.account_id=c.account_id and v.contact_id=c.id order by v.last_message_at desc nulls last,v.created_at desc,v.id limit 1) cv on true
 left join lateral (select x.stage_id,x.assigned_to,x.closed_at from public.deals x where x.account_id=c.account_id and (x.conversation_id=cv.id or (x.conversation_id is null and x.contact_id=c.id)) order by (x.conversation_id is not null) desc,x.created_at,x.id limit 1) d on true
 left join public.profiles pr on pr.id=d.assigned_to and pr.account_id=c.account_id
 where me.account_role in ('owner','admin') or (me.account_role='agent' and coalesce(cv.assigned_agent_id,pr.user_id)=me.user_id)
), classified as (
 select b.*,s.name stage_name,s.deal_status from base b left join stage_catalog s on s.id=b.stage_id
), scoped_tasks as (
 select t.user_id seller,t.starts_at,t.completed,t.kind from public.advisor_tasks t join me on t.account_id=me.account_id
 where t.kind in ('interview','video') and (me.account_role in ('owner','admin') or t.user_id=me.user_id)
), seller_ids as (
 select user_id seller,name from roster
 union all select null::uuid,'Sin asignar' where exists(select 1 from classified where seller is null)
), stats as (
 select r.seller,r.name,
 (select count(*) from classified c where c.seller is not distinct from r.seller) total,
 (select count(*) from classified c where c.seller is not distinct from r.seller and c.created_at>=p_start and c.created_at<p_end) new_clients,
 (select count(*) from classified c where c.seller is not distinct from r.seller and c.deal_status='won' and c.closed_at>=p_start and c.closed_at<p_end) won,
 (select count(*) from classified c where c.seller is not distinct from r.seller and c.deal_status='lost' and c.closed_at>=p_start and c.closed_at<p_end) lost,
 (select count(*) from classified c where c.seller is not distinct from r.seller and c.deal_status='won' and c.closed_at is null) undated_won,
 (select count(*) from scoped_tasks t where t.seller=r.seller and t.starts_at>=p_start and t.starts_at<p_end) interviews,
 (select count(*) from scoped_tasks t where t.seller=r.seller and t.starts_at>=p_start and t.starts_at<p_end and t.completed) completed,
 (select count(*) from scoped_tasks t where t.seller=r.seller and not t.completed and t.starts_at<now()) overdue,
 (select count(*) from scoped_tasks t where t.seller=r.seller and not t.completed and t.starts_at>=now() and t.starts_at<now()+interval '7 days') upcoming
 from seller_ids r
), stage_counts as (
 select seller,coalesce(stage_id::text,'none') stage_id,count(*) count from classified group by 1,2
), upcoming as (
 select t.seller,t.starts_at,t.kind from scoped_tasks t where not t.completed and t.starts_at>=now() and t.starts_at<now()+interval '7 days' order by t.starts_at limit 50
)
select jsonb_build_object('sellers',coalesce((select jsonb_agg(to_jsonb(s) order by s.won desc,s.name) from stats s),'[]'::jsonb),
 'stages',coalesce((select jsonb_agg(to_jsonb(s) order by s.position,s.name) from stage_catalog s),'[]'::jsonb),
 'stage_counts',coalesce((select jsonb_agg(to_jsonb(s)) from stage_counts s),'[]'::jsonb),
 'upcoming',coalesce((select jsonb_agg(to_jsonb(t) order by t.starts_at) from upcoming t),'[]'::jsonb));
$$;
revoke all on function public.valle_sales_dashboard(timestamptz,timestamptz) from public,anon;
grant execute on function public.valle_sales_dashboard(timestamptz,timestamptz) to authenticated;
