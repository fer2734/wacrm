create table public.commercial_objections (
 id uuid primary key default gen_random_uuid(), account_id uuid not null references public.accounts(id) on delete cascade,
 label text not null check(length(btrim(label)) between 1 and 100), active boolean not null default true,
 unique(account_id,id));
create unique index commercial_objections_label_idx on public.commercial_objections(account_id,lower(btrim(label)));
alter table public.commercial_objections enable row level security;
revoke all on public.commercial_objections from public,anon,authenticated;
grant select,insert on public.commercial_objections to authenticated;
grant update(label,active) on public.commercial_objections to authenticated;
create policy objection_catalog_read on public.commercial_objections for select to authenticated using(public.is_account_member(account_id));
create policy objection_catalog_add on public.commercial_objections for insert to authenticated with check(public.is_account_member(account_id,'admin'));
create policy objection_catalog_edit on public.commercial_objections for update to authenticated using(public.is_account_member(account_id,'admin')) with check(public.is_account_member(account_id,'admin'));
insert into public.commercial_objections(account_id,label) select a.id,v.label from public.accounts a cross join (values ('Cuota elevada'),('Falta de capital'),('Gastos administrativos'),('Desconfianza'),('Plazo de entrega'),('Condiciones de financiación'),('Precio del vehículo'),('Tasación del usado'),('Consultar con pareja o familia'),('Comparando propuestas'),('Situación económica'),('Disponibilidad de unidad'),('Compra futura'),('Otra objeción')) v(label);
create table public.conversation_objections (
 id uuid primary key default gen_random_uuid(),account_id uuid not null references public.accounts(id) on delete cascade,
 conversation_id uuid not null references public.conversations(id) on delete cascade,
 objection_id uuid not null,created_at timestamptz not null default now(),created_by uuid not null default auth.uid(),
 resolved_at timestamptz,resolved_by uuid,
 foreign key(account_id,objection_id) references public.commercial_objections(account_id,id),
 check((resolved_at is null)=(resolved_by is null)));
create unique index conversation_objections_active_idx on public.conversation_objections(conversation_id,objection_id) where resolved_at is null;
create index conversation_objections_account_idx on public.conversation_objections(account_id,objection_id,conversation_id);
alter table public.conversation_objections enable row level security;
revoke all on public.conversation_objections from public,anon,authenticated;
grant select on public.conversation_objections to authenticated;
grant insert(account_id,conversation_id,objection_id) on public.conversation_objections to authenticated;
grant update(resolved_at,resolved_by) on public.conversation_objections to authenticated;
create policy objection_read on public.conversation_objections for select to authenticated using(public.is_account_member(account_id,'agent') and exists(select 1 from public.conversations c where c.id=conversation_id and c.account_id=conversation_objections.account_id and (c.assigned_agent_id=(select auth.uid()) or public.is_account_member(c.account_id,'admin'))));
create policy objection_add on public.conversation_objections for insert to authenticated with check(public.is_account_member(account_id,'agent') and exists(select 1 from public.conversations c where c.id=conversation_id and c.account_id=conversation_objections.account_id and (c.assigned_agent_id=(select auth.uid()) or public.is_account_member(c.account_id,'admin'))) and created_by=(select auth.uid()) and resolved_at is null and exists(select 1 from public.commercial_objections o where o.id=objection_id and o.account_id=conversation_objections.account_id and o.active));
create policy objection_resolve on public.conversation_objections for update to authenticated using(resolved_at is null and public.is_account_member(account_id,'agent') and exists(select 1 from public.conversations c where c.id=conversation_id and c.account_id=conversation_objections.account_id and (c.assigned_agent_id=(select auth.uid()) or public.is_account_member(c.account_id,'admin')))) with check(resolved_at is not null and resolved_by=(select auth.uid()) and public.is_account_member(account_id,'agent') and exists(select 1 from public.conversations c where c.id=conversation_id and c.account_id=conversation_objections.account_id and (c.assigned_agent_id=(select auth.uid()) or public.is_account_member(c.account_id,'admin'))));
create function public.stamp_objection_resolution() returns trigger language plpgsql security invoker set search_path='' as $$ begin new.resolved_at=now();new.resolved_by=auth.uid();return new;end; $$;
revoke all on function public.stamp_objection_resolution() from public,anon,authenticated;
create trigger stamp_objection_resolution before update on public.conversation_objections for each row execute function public.stamp_objection_resolution();

create or replace function public.valle_admin_chat_metrics_v2(p_seller text default 'all',p_stage text default 'all',p_notes text default 'all',p_offset integer default 0,p_objection text default 'all')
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
), objection_rows as (
 select x.conversation_id,x.objection_id,o.label,x.resolved_at from public.conversation_objections x join public.commercial_objections o on o.id=x.objection_id and o.account_id=x.account_id join base b on b.id=x.conversation_id and b.account_id=x.account_id
), objection_counts as (
 select objection_id,label,count(*) filter(where resolved_at is null) pending,count(*) filter(where resolved_at is not null) resolved from objection_rows group by 1,2
), filtered as (
 select * from base where (p_stage='all' or stage_id=p_stage) and (p_notes='all' or (p_notes='with' and note_count>0) or (p_notes='without' and note_count=0)) and (p_objection='all' or (p_objection='none' and not exists(select 1 from objection_rows x where x.conversation_id=base.id and x.resolved_at is null)) or exists(select 1 from objection_rows x where x.conversation_id=base.id and x.objection_id::text=p_objection and x.resolved_at is null))
), page as (
 select id,name,phone,seller_name,stage_name,note_count,last_note,last_message_at,assigned_at,unread_count,coalesce((select jsonb_agg(x.label order by x.label) from objection_rows x where x.conversation_id=filtered.id and x.resolved_at is null),'[]'::jsonb) objections from filtered order by last_message_at desc nulls last,id offset greatest(coalesce(p_offset,0),0) limit 30
)
select jsonb_build_object('total',(select count(*) from base),'with_notes',(select count(*) from base where note_count>0),'without_notes',(select count(*) from base where note_count=0),'no_stage',(select count(*) from base where stage_id='none'),'notes',(select coalesce(sum(n),0) from notes),'stages',coalesce((select jsonb_agg(to_jsonb(s) order by chats desc,stage_name) from stages s),'[]'::jsonb),'sellers',coalesce((select jsonb_agg(to_jsonb(s) order by chats desc,seller_name) from sellers s),'[]'::jsonb),'objection_counts',coalesce((select jsonb_agg(to_jsonb(o) order by pending desc,label) from objection_counts o),'[]'::jsonb),'filtered_total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(p) order by last_message_at desc nulls last,id) from page p),'[]'::jsonb)) where exists(select 1 from me);
$$;
revoke all on function public.valle_admin_chat_metrics_v2(text,text,text,integer,text) from public,anon;
grant execute on function public.valle_admin_chat_metrics_v2(text,text,text,integer,text) to authenticated;
CREATE OR REPLACE FUNCTION public.sales_followup_list_v2(p_search text DEFAULT ''::text, p_stage uuid DEFAULT NULL::uuid, p_offset integer DEFAULT 0, p_limit integer DEFAULT 30, p_objection text DEFAULT 'all')
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
with me as (select account_id,account_role from public.profiles where user_id=auth.uid() limit 1),
base as (
 select ct.id,ct.name,ct.phone,ct.sales_info,cv.id as conversation_id,cv.last_message_at,cv.assigned_agent_id,coalesce(d.stage_id,ct.sales_stage_id) as stage_id,coalesce(d.pipeline_id,st.pipeline_id,(select pp.id from public.pipelines pp where pp.account_id=ct.account_id order by pp.created_at,pp.id limit 1)) as pipeline_id,
 coalesce(nullif(a.alias,''),nullif(ct.name,''),ct.phone) as display_name
 from public.contacts ct join me on me.account_id=ct.account_id
 left join lateral (select c.id,c.last_message_at,c.assigned_agent_id from public.conversations c where c.contact_id=ct.id and c.account_id=ct.account_id and (me.account_role<>'agent' or c.assigned_agent_id=auth.uid()) order by c.last_message_at desc nulls last,c.created_at desc,c.id limit 1) cv on true
 left join lateral (select stage_id,pipeline_id from public.deals where account_id=ct.account_id and conversation_id=cv.id order by created_at,id limit 1) d on true
 left join public.pipeline_stages st on st.id=ct.sales_stage_id
 left join public.contact_aliases a on a.contact_id=ct.id and a.user_id=auth.uid() and a.account_id=ct.account_id
 where me.account_role in ('owner','admin','agent') and (me.account_role<>'agent' or cv.id is not null)
 and (p_objection='all' or (p_objection='none' and not exists(select 1 from public.conversation_objections x where x.account_id=ct.account_id and x.conversation_id=cv.id and x.resolved_at is null)) or exists(select 1 from public.conversation_objections x where x.account_id=ct.account_id and x.conversation_id=cv.id and x.objection_id::text=p_objection and x.resolved_at is null))
 and (p_stage is null or coalesce(d.stage_id,ct.sales_stage_id)=p_stage)
 and (coalesce(p_search,'')='' or concat_ws(' ',ct.name,a.alias,ct.phone,ct.sales_info) ilike '%'||p_search||'%')
), page as (select * from base order by last_message_at desc nulls last,id offset greatest(p_offset,0) limit least(greatest(p_limit,1),60))
select jsonb_build_object('total',(select count(*) from base),'rows',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object(
'objections',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'objection_id',x.objection_id,'label',o.label,'resolved_at',x.resolved_at,'created_at',x.created_at) order by x.created_at desc) from public.conversation_objections x join public.commercial_objections o on o.account_id=x.account_id and o.id=x.objection_id where x.account_id=(select account_id from me) and x.conversation_id=p.conversation_id and x.resolved_at is null and (select account_role from me) in ('owner','admin','agent')),'[]'::jsonb),
'vars',coalesce((select f.vars from public.flow_runs f where f.conversation_id=p.conversation_id and f.account_id=(select account_id from me) order by f.started_at desc limit 1),'{}'::jsonb),
'notes',coalesce((select jsonb_agg(jsonb_build_object('id',n.id,'note_text',n.note_text,'created_at',n.created_at) order by n.created_at desc,n.id) from public.contact_notes n where n.contact_id=p.id and n.account_id=(select account_id from me)),'[]'::jsonb)
) order by p.last_message_at desc nulls last,p.id) from page p),'[]'::jsonb));
$function$;
revoke all on function public.sales_followup_list_v2(text,uuid,integer,integer,text) from public,anon;
grant execute on function public.sales_followup_list_v2(text,uuid,integer,integer,text) to authenticated;;
