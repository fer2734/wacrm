set local lock_timeout = '2s';
create index if not exists valle_activity_latest_visible on public.private_wa_messages
(account_id,user_id,linked_number,chat_id,sent_at desc nulls last)
where kind NOT IN ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history');
create index if not exists valle_activity_latest_sent on public.private_wa_messages
(account_id,user_id,linked_number,chat_id,sent_at desc nulls last)
where from_me and kind NOT IN ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history');

-- The signed callback must recheck membership and binding on every request.
create or replace function public.valle_sync_scope_v1(p_account uuid,p_user uuid,p_inbox uuid,p_number text,p_list boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('linked_number',i.linked_number,'rows',
 case when p_list and i.linked_number=p_number then coalesce((
 select jsonb_agg(r) from (select c.chat_id,c.bot_state,c.bot_revision,c.archived
 from public.private_wa_chats c where c.account_id=i.account_id and c.user_id=i.user_id and c.linked_number=i.linked_number
 and c.bot_state->>'status'='active' limit 1000) r),'[]'::jsonb) end)
 from public.private_wa_inboxes i join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id
 where i.id=p_inbox and i.user_id=p_user and i.account_id=p_account
$$;
revoke all on function public.valle_sync_scope_v1(uuid,uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.valle_sync_scope_v1(uuid,uuid,uuid,text,boolean) to service_role;

-- Only reconcile abandoned sales runs where an advisor has control.
create or replace function public.valle_reconcile_sales_v1()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 update public.flow_runs r set status='handed_off',ended_at=now(),end_reason='assigned_to_human'
 from public.conversations c, public.flows f
 where r.status='active' and r.last_advanced_at<now()-interval '1 day'
 and c.id=r.conversation_id and c.account_id=r.account_id and c.assigned_agent_id is not null and c.ai_autoreply_disabled
 and f.id=r.flow_id and f.account_id=r.account_id and f.trigger_config->>'sales_intake'='true';
 get diagnostics n = row_count;
 return jsonb_build_object('reconciled',n,'unmonitored',(
 select count(*) from public.private_wa_inboxes i left join public.private_wa_health h on h.inbox_id=i.id
 where nullif(i.linked_number,'') is not null and i.created_at<now()-interval '5 minutes'
 and (h.inbox_id is null or (h.state<>'paused' and h.last_seen_at<now()-interval '5 minutes'))));
end $$;
revoke all on function public.valle_reconcile_sales_v1() from public,anon,authenticated;
grant execute on function public.valle_reconcile_sales_v1() to service_role;
notify pgrst,'reload schema';