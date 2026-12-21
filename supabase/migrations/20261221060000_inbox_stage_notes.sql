create function public.valle_private_first(p_account uuid,p_linked text) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(chat_id,first_at),'{}') from (
 select chat_id,min(sent_at) first_at from public.private_wa_messages
 where user_id=auth.uid() and account_id=p_account and linked_number=p_linked and not from_me
 and kind not in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history')
 group by chat_id) x
$$;
create function public.valle_agenda_target(p_account uuid,p_phone text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare tel text; choices jsonb;
begin
 tel=regexp_replace(regexp_replace(p_phone,'[^0-9]','','g'),'^549?([0-9]{10})$','\1');
 if length(tel)<10 then return null;end if;
 select jsonb_agg(jsonb_build_object('inbox',i.id,'phone',regexp_replace(c.phone,'[^0-9]','','g'))) into choices
 from public.private_wa_chats c join public.private_wa_inboxes i using(account_id,user_id,linked_number)
 where c.account_id=p_account and c.user_id=auth.uid() and regexp_replace(regexp_replace(c.phone,'[^0-9]','','g'),'^549?([0-9]{10})$','\1')=tel;
 if jsonb_array_length(choices)=1 then return choices->0;end if;
 select jsonb_agg(jsonb_build_object('conversation',v.id)) into choices from public.conversations v join public.contacts c on c.id=v.contact_id
 where v.account_id=p_account and v.assigned_agent_id=auth.uid() and regexp_replace(regexp_replace(c.phone,'[^0-9]','','g'),'^549?([0-9]{10})$','\1')=tel;
 if jsonb_array_length(choices)=1 then return choices->0;end if;
 return null;
end $$;
create function public.valle_private_stage_note(p_account uuid,p_linked text,p_chat text,p_stage text,p_note text) returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_stage is null or p_stage not in ('No interesado','Seguimiento futuro') or coalesce(p_note,'')!~'[^[:space:]]' or length(p_note)>2000 then raise exception 'Nota obligatoria';end if;
 perform set_config('valle.stage_note',p_note,true);
 update public.private_wa_chats set stage=p_stage,stage_confirmed=true,stage_reviewed_at=now()
 where account_id=p_account and user_id=auth.uid() and chat_id=p_chat and linked_number=p_linked;
 if not found then raise exception 'Chat no disponible';end if;
 insert into public.private_wa_notes(account_id,user_id,linked_number,chat_id,body) values(p_account,auth.uid(),p_linked,p_chat,p_stage||' · '||trim(p_note));
end $$;
create function public.valle_stage_note(p_stage uuid,p_note text,p_conversation uuid default null,p_contact uuid default null,p_deal uuid default null,p_form jsonb default null,p_account uuid default null) returns void language plpgsql security invoker set search_path='' as $$
declare client uuid; acc uuid; label text; f public.deals;
begin
 if auth.uid() is null or coalesce(p_note,'')!~'[^[:space:]]' or length(p_note)>2000 then raise exception 'Nota obligatoria';end if;
 select name into strict label from public.pipeline_stages where id=p_stage;
 if lower(trim(label)) not in ('no interesado','seguimiento futuro') then raise exception 'Etapa no válida';end if;
 perform set_config('valle.stage_note',p_note,true);
 if p_conversation is not null then
  perform public.set_conversation_stage(p_conversation,p_stage);
  select contact_id,account_id into strict client,acc from public.conversations where id=p_conversation;
 elsif p_form is not null then
  f=jsonb_populate_record(null::public.deals,p_form);
  if p_deal is null then
   insert into public.deals(account_id,user_id,title,value,currency,contact_id,pipeline_id,stage_id,assigned_to,notes,expected_close_date,status)
   values(p_account,auth.uid(),f.title,f.value,f.currency,f.contact_id,f.pipeline_id,p_stage,f.assigned_to,f.notes,f.expected_close_date,'open') returning contact_id,account_id into strict client,acc;
  else
   update public.deals set title=f.title,value=f.value,currency=f.currency,contact_id=f.contact_id,pipeline_id=f.pipeline_id,stage_id=p_stage,assigned_to=f.assigned_to,notes=f.notes,expected_close_date=f.expected_close_date where id=p_deal and account_id=p_account returning contact_id,account_id into strict client,acc;
  end if;
 elsif p_deal is not null then
  update public.deals set stage_id=p_stage where id=p_deal returning contact_id,account_id into strict client,acc;
 else
  perform public.sales_followup_standalone_stage(p_contact,p_stage);
  select id,account_id into strict client,acc from public.contacts where id=p_contact;
 end if;
 insert into public.contact_notes(account_id,user_id,contact_id,note_text) values(acc,auth.uid(),client,label||' · '||trim(p_note));
end $$;
revoke execute on function public.valle_private_first(uuid,text) from public,anon; grant execute on function public.valle_private_first(uuid,text) to authenticated;
revoke execute on function public.valle_agenda_target(uuid,text) from public,anon; grant execute on function public.valle_agenda_target(uuid,text) to authenticated;
revoke execute on function public.valle_private_stage_note(uuid,text,text,text,text) from public,anon; grant execute on function public.valle_private_stage_note(uuid,text,text,text,text) to authenticated;
revoke execute on function public.valle_stage_note(uuid,text,uuid,uuid,uuid,jsonb,uuid) from public,anon; grant execute on function public.valle_stage_note(uuid,text,uuid,uuid,uuid,jsonb,uuid) to authenticated;
create function public.valle_require_stage_note() returns trigger language plpgsql security invoker set search_path='' as $$
declare label text;
begin
 if auth.uid() is null or auth.role() is distinct from 'authenticated' then return new;end if;
 if tg_table_name='deals' then
  if tg_op='UPDATE' and new.stage_id is not distinct from old.stage_id then return new; end if;
  select name into label from public.pipeline_stages where id=new.stage_id;
 elsif tg_table_name='contacts' then
  if new.sales_stage_id is not distinct from old.sales_stage_id then return new;end if;
  select name into label from public.pipeline_stages where id=new.sales_stage_id;
 else
  if tg_op='UPDATE' and new.stage is not distinct from old.stage and new.stage_confirmed is not distinct from old.stage_confirmed then return new;end if;
  if not new.stage_confirmed then return new; end if;
  label=new.stage;
 end if;
 if lower(trim(label)) in ('no interesado','seguimiento futuro') and coalesce(current_setting('valle.stage_note',true),'')!~'[^[:space:]]' then raise exception 'Nota obligatoria para esta etapa';end if;
 return new;
end $$;
revoke execute on function public.valle_require_stage_note() from public,anon,authenticated;
create trigger valle_require_stage_note before insert or update of stage_id on public.deals for each row execute function public.valle_require_stage_note();
create trigger valle_require_stage_note before update of sales_stage_id on public.contacts for each row execute function public.valle_require_stage_note();
create trigger valle_require_stage_note before insert or update of stage,stage_confirmed on public.private_wa_chats for each row execute function public.valle_require_stage_note();