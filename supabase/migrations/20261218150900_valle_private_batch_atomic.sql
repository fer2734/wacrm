-- One service-role transaction per signed WhatsApp message batch. Authorization
-- remains live; no browser role can execute this function.
create or replace function public.valle_private_batch_v1(
 p_account uuid,p_user uuid,p_inbox uuid,p_number text,p_chat text,
 p_patch jsonb,p_rows jsonb,p_cursor_id text,p_cursor_at timestamptz
) returns boolean language plpgsql security invoker set search_path='' as $$
declare
 old public.private_wa_chats%rowtype;
 next_chat public.private_wa_chats%rowtype;
 recent record;
begin
 if not exists (
  select 1 from public.private_wa_inboxes i
  join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id
  where i.id=p_inbox and i.account_id=p_account and i.user_id=p_user and i.linked_number=p_number
 ) then return false; end if;
 if p_chat is null or p_chat !~ '^[0-9-]+@(c\.us|lid|g\.us)$' or length(p_chat)>=100
    or jsonb_typeof(p_patch) is distinct from 'object'
    or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>100
 then raise exception 'Invalid batch' using errcode='22023'; end if;
 insert into public.private_wa_chats(account_id,user_id,linked_number,chat_id,name,phone,archived,unread_count,labels,wa_note,wa_note_id,wa_note_created_at,wa_note_modified_at)
 values(p_account,p_user,p_number,p_chat,coalesce(p_patch->>'name',''),p_patch->>'phone',
 coalesce((p_patch->>'archived')::boolean,false),coalesce((p_patch->>'unread_count')::integer,0),
 coalesce(p_patch->'labels','[]'::jsonb),p_patch->>'wa_note',p_patch->>'wa_note_id',
 (p_patch->>'wa_note_created_at')::timestamptz,(p_patch->>'wa_note_modified_at')::timestamptz)
 on conflict(account_id,user_id,linked_number,chat_id) do nothing;
 -- Serialize the checkpoint and preview of this one chat. Unrelated chats never share a lock.
 select * into strict old from public.private_wa_chats c
 where c.account_id=p_account and c.user_id=p_user and c.linked_number=p_number and c.chat_id=p_chat
 for update;
 next_chat:=old;
 if p_patch?'name' then next_chat.name:=p_patch->>'name'; end if;
 if p_patch?'phone' then next_chat.phone:=p_patch->>'phone'; end if;
 if p_patch?'archived' then next_chat.archived:=(p_patch->>'archived')::boolean; end if;
 if p_patch?'unread_count' then next_chat.unread_count:=(p_patch->>'unread_count')::integer; end if;
 if p_patch?'labels' then next_chat.labels:=p_patch->'labels'; end if;
 if p_patch?'wa_note' then next_chat.wa_note:=p_patch->>'wa_note'; end if;
 if p_patch?'wa_note_id' then next_chat.wa_note_id:=p_patch->>'wa_note_id'; end if;
 if p_patch?'wa_note_created_at' then next_chat.wa_note_created_at:=(p_patch->>'wa_note_created_at')::timestamptz; end if;
 if p_patch?'wa_note_modified_at' then next_chat.wa_note_modified_at:=(p_patch->>'wa_note_modified_at')::timestamptz; end if;
 insert into public.private_wa_messages(account_id,user_id,linked_number,chat_id,message_id,from_me,body,kind,has_media,sent_at)
 select p_account,p_user,p_number,p_chat,r.message_id,r.from_me,r.body,r.kind,r.has_media,r.sent_at
 from jsonb_to_recordset(p_rows) as r(message_id text,from_me boolean,body text,kind text,has_media boolean,sent_at timestamptz)
 where r.kind not in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history')
 on conflict(account_id,user_id,linked_number,chat_id,message_id) do nothing;
 select m.body,m.kind,m.sent_at into recent from public.private_wa_messages m
 where m.account_id=p_account and m.user_id=p_user and m.linked_number=p_number and m.chat_id=p_chat
 and m.kind not in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history')
 order by m.sent_at desc,m.message_id desc limit 1;
 if found and (old.last_message_at is null or old.last_message_at<=recent.sent_at) then
  next_chat.last_message:=coalesce(nullif(recent.body,''),recent.kind);
  next_chat.last_message_at:=recent.sent_at;
 end if;
 if p_cursor_id is not null and p_cursor_at is not null and
 (old.sync_cursor_at is null or old.sync_cursor_at<=p_cursor_at) then
  next_chat.sync_cursor:=p_cursor_id;next_chat.sync_cursor_at:=p_cursor_at;
 end if;
 -- Only emit a chat-change event when its metadata actually changed.
 if next_chat is distinct from old then
  update public.private_wa_chats c set name=next_chat.name,phone=next_chat.phone,
   archived=next_chat.archived,unread_count=next_chat.unread_count,labels=next_chat.labels,
   wa_note=next_chat.wa_note,wa_note_id=next_chat.wa_note_id,
   wa_note_created_at=next_chat.wa_note_created_at,wa_note_modified_at=next_chat.wa_note_modified_at,
   last_message=next_chat.last_message,last_message_at=next_chat.last_message_at,
   sync_cursor=next_chat.sync_cursor,sync_cursor_at=next_chat.sync_cursor_at
  where c.account_id=p_account and c.user_id=p_user and c.linked_number=p_number and c.chat_id=p_chat;
 end if;
 return true;
end $$;
revoke all on function public.valle_private_batch_v1(uuid,uuid,uuid,text,text,jsonb,jsonb,text,timestamptz) from public,anon,authenticated;
grant execute on function public.valle_private_batch_v1(uuid,uuid,uuid,text,text,jsonb,jsonb,text,timestamptz) to service_role;
