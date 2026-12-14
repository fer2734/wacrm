create or replace function public.private_wa_chat_cache_versions(p_inbox uuid)
returns table(chat_id text, version text)
language sql stable security invoker set search_path='' as $$
 select w.chat_id,md5(to_jsonb(w)::text)
 from public.private_wa_inboxes i
 join public.private_wa_chats w on w.account_id=i.account_id and w.user_id=i.user_id and w.linked_number=i.linked_number
 where i.id=p_inbox and i.user_id=(select auth.uid())
 order by w.chat_id
$$;
revoke all on function public.private_wa_chat_cache_versions(uuid) from public,anon,authenticated;
grant execute on function public.private_wa_chat_cache_versions(uuid) to authenticated;