-- Per-inbox commercial bot preferences. Existing inboxes remain enabled.
alter table public.private_wa_inboxes
  add column if not exists bot_enabled boolean not null default true,
  add column if not exists bot_resume_after timestamptz;
grant select(bot_enabled) on public.private_wa_inboxes to authenticated;

create or replace function public.valle_sync_scope_v1(p_account uuid,p_user uuid,p_inbox uuid,p_number text,p_list boolean)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('linked_number',i.linked_number,'bot_enabled',i.bot_enabled,'bot_resume_after',i.bot_resume_after,'rows',
 case when p_list and i.bot_enabled and i.linked_number=p_number then coalesce((
 select jsonb_agg(r) from (select c.chat_id,c.bot_state,c.bot_revision,c.archived
 from public.private_wa_chats c where c.account_id=i.account_id and c.user_id=i.user_id and c.linked_number=i.linked_number
 and c.bot_state->>'status'='active' limit 1000) r),'[]'::jsonb) when p_list then '[]'::jsonb end)
 from public.private_wa_inboxes i join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id
 where i.id=p_inbox and i.user_id=p_user and i.account_id=p_account and p.account_role='agent'
$$;
revoke all on function public.valle_sync_scope_v1(uuid,uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.valle_sync_scope_v1(uuid,uuid,uuid,text,boolean) to service_role;

-- Service role only; route verifies authenticated caller, and RPC rechecks exact scope.
-- Toggle and bot-save use the same inbox row lock to serialize against each other.
create or replace function public.valle_private_bot_toggle_v1(p_account uuid,p_user uuid,p_inbox uuid,p_enabled boolean)
returns jsonb language plpgsql set search_path='' as $$
declare box public.private_wa_inboxes%rowtype;
begin
 if p_enabled is null then return null; end if;
 select i.* into box from public.private_wa_inboxes i
 join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id and p.account_role='agent'
 where i.id=p_inbox and i.account_id=p_account and i.user_id=p_user for update of i;
 if not found then return null; end if;
 if box.bot_enabled is distinct from p_enabled then
  update public.private_wa_inboxes set bot_enabled=p_enabled,
   bot_resume_after=case when p_enabled then clock_timestamp() else bot_resume_after end
   where id=box.id;
  if not p_enabled and box.linked_number is not null then
   -- Keep flow history and collected variables, but never resume old automatic sends.
   update public.private_wa_chats c set bot_state=c.bot_state||jsonb_build_object('status','manual','reason','bot_disabled'),
    bot_revision=c.bot_revision+1
   where c.account_id=box.account_id and c.user_id=box.user_id and c.linked_number=box.linked_number and c.bot_state->>'status'='active';
  end if;
 end if;
 return jsonb_build_object('enabled',p_enabled);
end $$;
revoke all on function public.valle_private_bot_toggle_v1(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.valle_private_bot_toggle_v1(uuid,uuid,uuid,boolean) to service_role;

create or replace function public.valle_private_bot_save_v1(p_account uuid,p_user uuid,p_inbox uuid,p_number text,p_chat text,p_rev integer,p_state jsonb)
returns integer language plpgsql set search_path='' as $$
declare box public.private_wa_inboxes%rowtype; next_rev integer;
begin
 if p_rev is null or p_rev<0 or p_state is null or jsonb_typeof(p_state)<>'object' or coalesce(p_state->>'status','') not in ('active','completed','timeout','manual','error') then return null; end if;
 select i.* into box from public.private_wa_inboxes i
 join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id and p.account_role='agent'
 where i.id=p_inbox and i.account_id=p_account and i.user_id=p_user and i.linked_number=p_number for update of i;
 if not found or not box.bot_enabled then return null; end if;
 update public.private_wa_chats c set bot_state=p_state,bot_revision=p_rev+1
 where c.account_id=box.account_id and c.user_id=box.user_id and c.linked_number=box.linked_number and c.chat_id=p_chat
  and c.bot_revision=p_rev and (not c.archived or p_state->>'status'<>'active')
  and (c.bot_state is null or c.bot_state->>'status'='active' or c.bot_state->>'status'=p_state->>'status')
  and (c.bot_state is not null or box.bot_resume_after is null or exists (
   select 1 from public.private_wa_messages m where m.account_id=c.account_id and m.user_id=c.user_id and m.linked_number=c.linked_number and m.chat_id=c.chat_id
    and m.message_id=p_state->>'lastInboundId' and not m.from_me and m.sent_at>box.bot_resume_after
  ))
 returning c.bot_revision into next_rev;
 return next_rev;
end $$;
revoke all on function public.valle_private_bot_save_v1(uuid,uuid,uuid,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.valle_private_bot_save_v1(uuid,uuid,uuid,text,text,integer,jsonb) to service_role;
