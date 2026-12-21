lock table public.pipeline_stages,public.deals,public.contacts,public.private_wa_chats in share row exclusive mode;
do $$
declare p record;
begin
 for p in select id,pipeline_id,position from public.pipeline_stages where name='Sin contacto efectivo' loop
  if exists(select from public.deals where stage_id=p.id) or exists(select from public.contacts where sales_stage_id=p.id) or exists(select from public.private_wa_chats where lower(stage)='sin contacto efectivo') then
   raise exception 'Hay clientes en Sin contacto efectivo; revisar antes de retirar';
  end if;
  if exists(select from public.automations where trigger_config::text like '%'||p.id::text||'%') then
   raise exception 'Etapa referenciada en automatización';
  end if;
  delete from public.pipeline_stages where id=p.id;
  update public.pipeline_stages set position=position-1 where pipeline_id=p.pipeline_id and position>p.position;
 end loop;
end $$;

CREATE OR REPLACE FUNCTION public.valle_incoming_stage()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where d.conversation_id=cv and s.id=d.stage_id and moment>coalesce(d.stage_reviewed_at,d.created_at) and (s.name in ('Sin respuesta','Seguimiento futuro') or (s.name='No interesado' and expressed))
  and not exists(select from public.conversation_archives ar join public.conversations c on c.id=ar.conversation_id and ar.user_id=c.assigned_agent_id where ar.conversation_id=cv);
 elsif tg_table_name='private_wa_messages' then
  update public.private_wa_chats set stage='Contactado',stage_reviewed_at=now()
  where account_id=new.account_id and user_id=new.user_id and linked_number=new.linked_number and chat_id=new.chat_id and stage_confirmed and moment>stage_reviewed_at and (stage in ('Sin respuesta','Seguimiento futuro') or (stage='No interesado' and expressed));
 end if;
 return new;
exception when others then
 raise warning 'valle_incoming_stage %',sqlstate;return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.valle_require_stage_note()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare label text; k text; cid uuid; cv uuid; who uuid; tel text; line text; chat text; a uuid:=new.account_id; m text;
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
 if label not in ('Interesado','Próximo a cierre','Seguimiento futuro') then return new;end if;
 who=coalesce(who,auth.uid());
 if cid is not null then k='c:'||cid;select phone into tel from public.contacts where id=cid and account_id=a;else k='p:'||line||':'||chat;end if;
 if label in ('Interesado','Próximo a cierre','Seguimiento futuro') then
  select month_key into m from public.valle_sales_events where account_id=a and ref=k and action='month' and (cid is not null or actor=who) order by id desc limit 1;
  if m is null or m<to_char(now() at time zone 'America/Argentina/Buenos_Aires','YYYY-MM') then raise exception 'Elegí el mes de ingreso antes de cambiar la etapa';end if;
 end if;
 if label in ('Interesado','Seguimiento futuro') and not exists(
 select from public.advisor_tasks t where t.account_id=a and t.user_id=who and not t.completed and t.starts_at>now() and
 (t.contact_id=cid or (t.contact_id is null and length(regexp_replace(tel,'[^0-9]','','g'))>=10 and right(regexp_replace(t.client_phone,'[^0-9]','','g'),10)=right(regexp_replace(tel,'[^0-9]','','g'),10)))) then
 raise exception 'Agendá el próximo contacto antes de cambiar la etapa';
 end if;
 return new;
end $function$
;
