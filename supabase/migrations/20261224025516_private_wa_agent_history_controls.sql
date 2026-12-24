-- Private inboxes belong to agents; history clearing preserves the link and sync checkpoints.
alter table public.private_wa_inboxes add column if not exists history_cleared_at timestamptz;
grant select(history_cleared_at) on public.private_wa_inboxes to authenticated;
drop policy if exists private_inbox_agent_only on public.private_wa_inboxes;
create policy private_inbox_agent_only on public.private_wa_inboxes as restrictive for all to authenticated
 using (exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.account_id=private_wa_inboxes.account_id and p.account_role='agent'))
 with check (exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.account_id=private_wa_inboxes.account_id and p.account_role='agent'));

CREATE OR REPLACE FUNCTION public.valle_private_batch_v1(p_account uuid, p_user uuid, p_inbox uuid, p_number text, p_chat text, p_patch jsonb, p_rows jsonb, p_cursor_id text, p_cursor_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 old public.private_wa_chats%rowtype;
 next_chat public.private_wa_chats%rowtype;
 recent record;
 cutoff timestamptz;
begin
 select i.history_cleared_at into cutoff from public.private_wa_inboxes i
 join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id
 where i.id=p_inbox and i.account_id=p_account and i.user_id=p_user and i.linked_number=p_number and p.account_role='agent'
 for share of i;
 if not found then return false; end if;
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
 where (cutoff is null or r.sent_at>cutoff)
 and r.kind not in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history')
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
end $function$;
CREATE OR REPLACE FUNCTION public.valle_sync_scope_v1(p_account uuid, p_user uuid, p_inbox uuid, p_number text, p_list boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('linked_number',i.linked_number,'rows',
 case when p_list and i.linked_number=p_number then coalesce((
 select jsonb_agg(r) from (select c.chat_id,c.bot_state,c.bot_revision,c.archived
 from public.private_wa_chats c where c.account_id=i.account_id and c.user_id=i.user_id and c.linked_number=i.linked_number
 and c.bot_state->>'status'='active' limit 1000) r),'[]'::jsonb) end)
 from public.private_wa_inboxes i join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id
 where i.id=p_inbox and i.user_id=p_user and i.account_id=p_account and p.account_role='agent'
$function$;

create or replace function public.valle_private_history_v1(
 p_account uuid,p_user uuid,p_inbox uuid,p_expected_number text,p_action text
) returns jsonb language plpgsql set search_path='' as $$
declare i public.private_wa_inboxes%rowtype;
 cutoff timestamptz;
 messages_deleted bigint:=0;
 notes_deleted bigint:=0;
 audio_paths jsonb:='[]'::jsonb;
begin
 select box.* into i from public.private_wa_inboxes box
 join public.profiles p on p.user_id=box.user_id and p.account_id=box.account_id
 where box.id=p_inbox and box.account_id=p_account and box.user_id=p_user and p.account_role='agent'
 for update of box;
 if not found or i.linked_number is distinct from p_expected_number then
  return jsonb_build_object('ok',false,'reason','scope');
 end if;
 if p_action='delete-inbox' then
  if i.linked_number is not null then return jsonb_build_object('ok',false,'reason','linked'); end if;
  delete from public.private_wa_shared_history h where h.account_id=p_account and h.source_user_id=p_user and h.source_inbox_id=p_inbox;
  delete from public.private_wa_inboxes b where b.id=p_inbox and b.account_id=p_account and b.user_id=p_user;
  return jsonb_build_object('ok',true,'messages',0,'notes',0,'audio_paths','[]'::jsonb);
 elsif p_action='clear-history' then
  if i.linked_number is null then return jsonb_build_object('ok',false,'reason','unlinked'); end if;
  cutoff:=clock_timestamp();
  update public.private_wa_inboxes b set history_cleared_at=cutoff where b.id=p_inbox;
  delete from public.private_wa_messages m where m.account_id=p_account and m.user_id=p_user and m.linked_number=i.linked_number;
  get diagnostics messages_deleted=row_count;
  with removed as (
   delete from public.private_wa_notes n where n.account_id=p_account and n.user_id=p_user and n.linked_number=i.linked_number returning n.audio_path
  ) select count(*),coalesce(jsonb_agg(audio_path) filter(where audio_path is not null),'[]'::jsonb) into notes_deleted,audio_paths from removed;
  -- Retain cursor and CRM stage/bot state so the next reconciliation never restarts old conversations.
  update public.private_wa_chats c set last_message=null,last_message_at=null,unread_count=0,local_note=null
  where c.account_id=p_account and c.user_id=p_user and c.linked_number=i.linked_number;
  return jsonb_build_object('ok',true,'messages',messages_deleted,'notes',notes_deleted,'audio_paths',audio_paths,'cutoff',cutoff);
 end if;
 return jsonb_build_object('ok',false,'reason','invalid_action');
end $$;
revoke all on function public.valle_private_history_v1(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.valle_private_history_v1(uuid,uuid,uuid,text,text) to service_role;
