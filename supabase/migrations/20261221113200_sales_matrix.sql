create schema valle_restore_2112;
revoke all on schema valle_restore_2112 from public,anon,authenticated;
lock table public.pipeline_stages,public.deals,public.contacts,public.private_wa_chats in share row exclusive mode;
create table valle_restore_2112.stages as table public.pipeline_stages;
create table valle_restore_2112.deals as select id,account_id,conversation_id,contact_id,assigned_to,stage_id,stage_reviewed_at,status,closed_at,updated_at from public.deals;
create table valle_restore_2112.contacts as select id,sales_stage_id,updated_at from public.contacts;
create table valle_restore_2112.wa as select account_id,user_id,linked_number,chat_id,stage,stage_confirmed,stage_reviewed_at from public.private_wa_chats;
create table valle_restore_2112.defs as select proname,pg_get_functiondef(oid) body from pg_proc where proname in ('valle_stage_note','valle_private_stage_note','valle_require_stage_note');
do $$
declare pid uuid:='5e6c8e1f-0967-468c-8681-345b6903e7f0'; dest uuid; removed uuid[]; n bigint;
begin
 if (select count(*) from public.pipeline_stages where pipeline_id=pid)<>13 then raise exception 'Catálogo diferente';end if;
 select count(*) into n from public.contact_stage_history;
 select id into strict dest from public.pipeline_stages where pipeline_id=pid and name='No responde llamada - Envié WhatsApp';
 select array_agg(id) into removed from public.pipeline_stages where pipeline_id=pid and name in ('No responde mensajes y corta llamada','WhatsApp enviado - Sin respuesta','DERIVAR - SIN RESPUESTA');
 if cardinality(removed) is distinct from 3 then raise exception 'Revisar catálogo';end if;
 if exists(select from public.automations a cross join unnest(removed) k where a.trigger_config::text like '%'||k::text||'%') then raise exception 'automations references';end if;
 alter table public.deals disable trigger log_deal_stage_change;
 alter table public.deals disable trigger z_stamp_deal_stage_review;
 alter table public.deals disable trigger set_updated_at;
 update public.deals set stage_id=dest where stage_id=any(removed);
 alter table public.deals enable trigger log_deal_stage_change;
 alter table public.deals enable trigger z_stamp_deal_stage_review;
 alter table public.deals enable trigger set_updated_at;
 if exists(select from public.contacts where sales_stage_id=any(removed)) then raise exception 'contactos independientes'; end if;
 delete from public.pipeline_stages where id=any(removed);
 update public.pipeline_stages s set name=v.label,position=v.pos,color=v.color from (values
 (0,'Nuevo',0,'#2563eb'),(1,'Sin respuesta',1,'#94a3b8'),(4,'Contactado',2,'#ca8a04'),(3,'Propuesta enviada',3,'#ea580c'),(5,'Interesado',4,'#16a34a'),(12,'Entrevista pactada',5,'#9333ea'),(6,'Próximo a cierre',6,'#dc2626'),(8,'Venta cerrada',7,'#059669'),(7,'Seguimiento futuro',8,'#4f46e5'),(9,'No interesado',9,'#be123c')) v(oldpos,label,pos,color) where s.pipeline_id=pid and s.position=v.oldpos;
 insert into public.pipeline_stages(pipeline_id,name,position,color,deal_status) values(pid,'Sin contacto efectivo',10,'#64748b','lost');
 update public.private_wa_chats c set stage=t.name from valle_restore_2112.stages s join public.pipeline_stages t on t.id=case when s.id=any(removed) then dest else s.id end join public.pipelines p on p.id=t.pipeline_id where c.account_id=p.account_id and c.stage=s.name and c.stage<>t.name;
 if exists(select from public.deals d join valle_restore_2112.deals b using(id) where (d.assigned_to,d.contact_id,d.stage_reviewed_at,d.status,d.updated_at,d.closed_at) is distinct from (b.assigned_to,b.contact_id,b.stage_reviewed_at,b.status,b.updated_at,b.closed_at)) or (select count(*) from public.contact_stage_history)<>n then raise exception 'Cambió historial';end if;
end $$;
create table public.valle_sales_events (
 id bigint generated always as identity primary key, account_id uuid not null, actor uuid not null, ref text not null,
 action text not null check(action in ('month','attempt')), month_key text, happened timestamptz not null default now());
alter table public.valle_sales_events enable row level security;
revoke all on public.valle_sales_events from public,anon,authenticated;
create index valle_event_ref on public.valle_sales_events(account_id,ref,id desc);
create function public.valle_client_access(a uuid,k text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles u where u.account_id=a and u.user_id=auth.uid() and u.account_role in ('agent','admin','owner') and
 (case when left(k,2)='c:' then exists(select from public.contacts ct where ct.account_id=a and ct.id=substring(k from 3)::uuid and (u.account_role in ('owner','admin') or exists(select from public.conversations c where c.contact_id=ct.id and c.account_id=a and c.assigned_agent_id=u.user_id)))
 else left(k,2)='p:' and exists(select from public.private_wa_chats w where w.user_id=u.user_id and w.account_id=a and w.linked_number=split_part(k,':',2) and w.chat_id=substring(k from length(w.linked_number)+4)) end))
$$;
create function public.valle_months(p_account uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(ref,month_key),'{}') from
 (select distinct on(ref) ref,month_key from public.valle_sales_events where account_id=p_account and action='month' and (left(ref,2)='c:' or actor=auth.uid()) order by ref,id desc) l where public.valle_client_access(p_account,ref)
$$;
create function public.valle_sales_event(p_account uuid,p_key text,p_action text,p_month text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare m date:=date_trunc('month',now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
 if not public.valle_client_access(p_account,p_key) then raise exception 'Sin acceso';end if;
 if p_action='history' then return (select coalesce(jsonb_agg(jsonb_build_object('when',e.happened,'month',e.month_key,'by',p.full_name) order by e.id desc),'[]') from public.valle_sales_events e left join public.profiles p on p.user_id=e.actor and p.account_id=e.account_id where e.account_id=p_account and e.ref=p_key and e.action='month' and (left(p_key,2)='c:' or e.actor=auth.uid()));end if;
 if p_month is not null and (p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or p_month<to_char(m,'YYYY-MM') or p_month>to_char(m+interval '12 months','YYYY-MM')) then raise exception 'Mes fuera de rango'; end if;
 insert into public.valle_sales_events(account_id,actor,ref,action,month_key) values(p_account,auth.uid(),p_key,p_action,p_month);
 return 'true';
end $$;
do $$
declare f record;
begin
 for f in select * from valle_restore_2112.defs where proname in ('valle_stage_note','valle_private_stage_note') loop
 if position('''Seguimiento futuro''' in f.body)=0 and position('''seguimiento futuro''' in f.body)=0 then raise exception 'Firma inesperada';end if;
 execute replace(replace(f.body,'''seguimiento futuro'')','''seguimiento futuro'',''próximo a cierre'')'),'''Seguimiento futuro'')','''Seguimiento futuro'',''Próximo a cierre'')');
 end loop;
end $$;
create or replace function public.valle_require_stage_note() returns trigger language plpgsql security definer set search_path='' as $$
declare label text; k text; cid uuid; cv uuid; who uuid; tel text; line text; chat text; a uuid:=new.account_id; m text; cnt int;
begin
 if auth.uid() is null or auth.role() is distinct from 'authenticated' then return new;end if;
 if tg_table_name='deals' then
  if tg_op='UPDATE' and new.stage_id is not distinct from old.stage_id then return new;end if;
  select name into label from public.pipeline_stages where id=new.stage_id;
  cid=new.contact_id;cv=new.conversation_id;
  select user_id into who from public.profiles where id=new.assigned_to;
 elsif tg_table_name='contacts' then
  if new.sales_stage_id is not distinct from old.sales_stage_id then return new;end if;
  select name into label from public.pipeline_stages where id=new.sales_stage_id;
  cid=new.id;
 else
  if tg_op='UPDATE' and new.stage is not distinct from old.stage and new.stage_confirmed is not distinct from old.stage_confirmed then return new;end if;
  if not new.stage_confirmed then return new;end if;
  label=new.stage;who=new.user_id;tel=new.phone;line=new.linked_number;chat=new.chat_id;
 end if;
 if label in ('No interesado','Seguimiento futuro','Próximo a cierre') and coalesce(current_setting('valle.stage_note',true),'')!~'[^[:space:]]' then raise exception 'Nota obligatoria para esta etapa';end if;
 if label not in ('Interesado','Próximo a cierre','Seguimiento futuro','Entrevista pactada','Sin contacto efectivo') then return new;end if;
 who=coalesce(who,auth.uid());
 if cid is not null then k='c:'||cid;select phone into tel from public.contacts where id=cid and account_id=a;else k='p:'||line||':'||chat;end if;
 if label in ('Interesado','Próximo a cierre','Seguimiento futuro') then
  select month_key into m from public.valle_sales_events where account_id=a and ref=k and action='month' and (cid is not null or actor=who) order by id desc limit 1;
  if m is null or m<to_char(now() at time zone 'America/Argentina/Buenos_Aires','YYYY-MM') then raise exception 'Elegí el mes de ingreso antes de cambiar la etapa';end if;
 end if;
 if label in ('Interesado','Seguimiento futuro','Entrevista pactada') and not exists(
 select from public.advisor_tasks t where t.account_id=a and t.user_id=who and not t.completed and t.starts_at>now() and (label<>'Entrevista pactada' or t.kind in ('interview','video')) and
 (t.contact_id=cid or (t.contact_id is null and length(regexp_replace(tel,'[^0-9]','','g'))>=10 and right(regexp_replace(t.client_phone,'[^0-9]','','g'),10)=right(regexp_replace(tel,'[^0-9]','','g'),10)))) then
 if label='Entrevista pactada' then raise exception 'Agendá una entrevista o videollamada futura para este cliente';end if;
 raise exception 'Agendá el próximo contacto antes de cambiar la etapa';
 end if;
 if label='Sin contacto efectivo' then
 select count(distinct (stamp at time zone 'America/Argentina/Buenos_Aires')::date) into cnt from (
 select happened stamp from public.valle_sales_events where ref=k and account_id=a and action='attempt' and (cid is not null or actor=who)
 union all select created_at from public.messages where conversation_id=cv and sender_type='agent' and status is distinct from 'failed' and not coalesce(ai_generated,false)
 union all select sent_at from public.private_wa_messages where account_id=a and user_id=who and linked_number=line and chat_id=chat and from_me and kind in ('chat','audio','ptt','image','video','document','text')) t;
 if cnt<3 then raise exception 'Se requieren intentos en tres días diferentes. Registrados: %',cnt;end if;
 end if;
 return new;
end $$;
create function public.valle_matrix(p_account uuid,p_inbox uuid default null) returns jsonb language plpgsql stable security invoker set search_path='' set jit=off as $$
declare line text; result jsonb;
begin
 if p_inbox is null then
 select jsonb_agg(jsonb_build_object('id',d.id,'cid',d.contact_id,'cv',c.id,'name',coalesce(nullif(ct.name,''),d.title),'phone',ct.phone,'seller',c.assigned_agent_id,'stage',s.name,'stageId',s.id,'at',d.stage_reviewed_at,'first',c.first_inbound_at,'editable',true,'agenda',t.starts_at)) into result
 from public.deals d join public.conversations c on c.id=d.conversation_id join public.contacts ct on ct.id=d.contact_id join public.pipeline_stages s on s.id=d.stage_id
 join public.profiles u on u.account_id=d.account_id and u.user_id=auth.uid() and (u.account_role in ('owner','admin') or (u.account_role='agent' and c.assigned_agent_id=auth.uid()))
 left join (select contact_id,user_id,min(starts_at) starts_at from public.advisor_tasks where account_id=p_account and not completed group by contact_id,user_id) t on t.contact_id=ct.id and t.user_id=c.assigned_agent_id
 where d.account_id=p_account and not exists(select from public.conversation_archives ar where ar.conversation_id=c.id and ar.user_id=auth.uid());
 else
 select linked_number into strict line from public.private_wa_inboxes where account_id=p_account and user_id=auth.uid() and id=p_inbox;
 with matches as materialized(select j->>'chat_id' chat_id,j from jsonb_array_elements(public.private_wa_crm_stage_matches(p_inbox)) j),
 tasks as materialized(select contact_id,client_phone,starts_at from public.advisor_tasks where account_id=p_account and user_id=auth.uid() and not completed),
 msgs as materialized(select public.valle_private_first(p_account,line) dates)
 select jsonb_agg(jsonb_build_object('id',w.chat_id,'cid',j->>'contact_id','cv',j->>'conversation_id','name',coalesce(nullif(w.alias,''),w.name,w.phone),'phone',w.phone,'line',line,'seller',auth.uid(),'stage',coalesce(j->>'stage_name',case when w.stage_confirmed then w.stage else 'Sin estado' end),'stageId',j->>'stage_id','at',case when j is null then w.stage_reviewed_at else (j->>'reviewed_at')::timestamptz end,'first',dates->>w.chat_id,'editable',coalesce((j->>'editable')::boolean,true),'agenda',t.starts_at)) into result
 from public.private_wa_chats w cross join msgs left join matches using(chat_id)
 left join lateral(select min(starts_at) starts_at from tasks where contact_id=(j->>'contact_id')::uuid or (contact_id is null and length(w.phone)>=10 and right(regexp_replace(client_phone,'[^0-9]','','g'),10)=right(regexp_replace(w.phone,'[^0-9]','','g'),10))) t on true
 where w.account_id=p_account and w.linked_number=line and w.user_id=auth.uid() and not w.archived;
 end if;
 return coalesce(result,'[]');
end $$;
revoke all on function public.valle_client_access(uuid,text) from public,anon,authenticated;
revoke all on function public.valle_matrix(uuid,uuid),public.valle_months(uuid),public.valle_sales_event(uuid,text,text,text) from public,anon;
grant execute on function public.valle_matrix(uuid,uuid),public.valle_months(uuid),public.valle_sales_event(uuid,text,text,text) to authenticated;
create function public.valle_incoming_stage() returns trigger language plpgsql security definer set search_path='' as $$
declare cv uuid; txt text; moment timestamptz; expressed boolean; tel text; mapped uuid[];
begin
 if tg_table_name='messages' then
  cv=new.conversation_id;txt=new.content_text;moment=new.created_at;
 else
  if new.kind not in ('chat','text','ptt','audio','image','video','document') then return new;end if;
  txt=new.body;moment=new.sent_at;
  if moment<now()-interval '10 minutes' then return new;end if;
  select w.phone into tel from public.private_wa_chats w where w.account_id=new.account_id and w.user_id=new.user_id and w.linked_number=new.linked_number and w.chat_id=new.chat_id and not w.archived;
  if not found then return new;end if;
  if length(regexp_replace(tel,'[^0-9]','','g'))>=10 then
   select array_agg(c.id) into mapped from public.contacts c where c.account_id=new.account_id and right(regexp_replace(c.phone,'[^0-9]','','g'),10)=right(regexp_replace(tel,'[^0-9]','','g'),10);
   if cardinality(mapped)=1 then select id into cv from public.conversations where contact_id=mapped[1] and assigned_agent_id=new.user_id order by last_message_at desc nulls last limit 1;end if;
  end if;
 end if;
 expressed=coalesce(lower(trim(txt)) ~ '^(sí[ ,]+|si[ ,]+|ahora sí[ ,]+)?(me interesa (avanzar|retomar|empezar)|quiero (avanzar|retomar|empezar|arrancar|contratar|inscribirme))[.! ]*$' ,false);
 if cv is not null then
  update public.deals d set stage_id=t.id from public.pipeline_stages s join public.pipeline_stages t on t.pipeline_id=s.pipeline_id and t.name='Contactado'
  where d.conversation_id=cv and s.id=d.stage_id and moment>coalesce(d.stage_reviewed_at,d.created_at) and (s.name in ('Sin respuesta','Sin contacto efectivo','Seguimiento futuro') or (s.name='No interesado' and expressed))
  and not exists(select from public.conversation_archives ar join public.conversations c on c.id=ar.conversation_id and ar.user_id=c.assigned_agent_id where ar.conversation_id=cv);
 elsif tg_table_name='private_wa_messages' then
  update public.private_wa_chats set stage='Contactado',stage_reviewed_at=now()
  where account_id=new.account_id and user_id=new.user_id and linked_number=new.linked_number and chat_id=new.chat_id and stage_confirmed and moment>stage_reviewed_at and (stage in ('Sin respuesta','Sin contacto efectivo','Seguimiento futuro') or (stage='No interesado' and expressed));
 end if;
 return new;
exception when others then
 raise warning 'valle_incoming_stage %',sqlstate;return new;
end $$;
revoke all on function public.valle_incoming_stage() from public,anon,authenticated;
create trigger valle_incoming_stage after insert on public.messages for each row when(new.sender_type='customer') execute function public.valle_incoming_stage();
create trigger valle_incoming_stage after insert on public.private_wa_messages for each row when(not new.from_me) execute function public.valle_incoming_stage();
