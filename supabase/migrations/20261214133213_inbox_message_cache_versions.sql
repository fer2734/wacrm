create or replace function public.inbox_message_cache_versions(p_conversation uuid,p_limit integer default 200)
returns table(id uuid, version text)
language sql stable security invoker set search_path='' as $$
 select m.id,md5(to_jsonb(m)::text)
 from public.conversations c
 join public.profiles p on p.account_id=c.account_id and p.user_id=(select auth.uid())
 cross join lateral (
  select x.* from public.messages x where x.conversation_id=c.id
  order by x.created_at desc,x.id desc limit least(greatest(coalesce(p_limit,200),1),1000)
 ) m
 where c.id=p_conversation and (p.account_role<>'agent' or c.assigned_agent_id=p.user_id)
 order by m.created_at desc,m.id desc
$$;
create or replace function public.private_wa_message_cache_versions(p_inbox uuid,p_chat text,p_limit integer default 60)
returns table(id text, version text)
language sql stable security invoker set search_path='' as $$
 select m.message_id,md5(to_jsonb(m)::text)
 from public.private_wa_inboxes i
 join public.private_wa_chats w on w.account_id=i.account_id and w.user_id=i.user_id and w.linked_number=i.linked_number and w.chat_id=p_chat
 cross join lateral (
  select x.* from public.private_wa_messages x
  where x.account_id=w.account_id and x.user_id=w.user_id and x.linked_number=w.linked_number and x.chat_id=w.chat_id
  and x.kind not in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history')
  order by x.sent_at desc,x.message_id desc limit least(greatest(coalesce(p_limit,60),1),1000)
 ) m
 where i.id=p_inbox and i.user_id=(select auth.uid())
 order by m.sent_at desc,m.message_id desc
$$;
revoke all on function public.inbox_message_cache_versions(uuid,integer),public.private_wa_message_cache_versions(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.inbox_message_cache_versions(uuid,integer),public.private_wa_message_cache_versions(uuid,text,integer) to authenticated;