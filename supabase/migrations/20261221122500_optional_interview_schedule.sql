CREATE OR REPLACE FUNCTION public.valle_require_stage_note()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if label not in ('Interesado','Próximo a cierre','Seguimiento futuro','Sin contacto efectivo') then return new;end if;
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
 if label='Sin contacto efectivo' then
 select count(distinct (stamp at time zone 'America/Argentina/Buenos_Aires')::date) into cnt from (
 select happened stamp from public.valle_sales_events where ref=k and account_id=a and action='attempt' and (cid is not null or actor=who)
 union all select created_at from public.messages where conversation_id=cv and sender_type='agent' and status is distinct from 'failed' and not coalesce(ai_generated,false)
 union all select sent_at from public.private_wa_messages where account_id=a and user_id=who and linked_number=line and chat_id=chat and from_me and kind in ('chat','audio','ptt','image','video','document','text')) t;
 if cnt<3 then raise exception 'Se requieren intentos en tres días diferentes. Registrados: %',cnt;end if;
 end if;
 return new;
end $function$
;