create table if not exists public.internal_chat_reads (
 account_id uuid not null references public.accounts(id),
 user_id uuid not null,
 conversation_key text not null check(conversation_key='general' or conversation_key ~ '^[0-9a-f-]{36}$'),
 read_through timestamptz not null,
 primary key(account_id,user_id,conversation_key)
);
alter table public.internal_chat_reads enable row level security;
revoke all on public.internal_chat_reads from anon,authenticated;
grant select,insert,update on public.internal_chat_reads to authenticated;
drop policy if exists internal_reads_own on public.internal_chat_reads;
create policy internal_reads_own on public.internal_chat_reads for all to authenticated
using(user_id=(select auth.uid()) and public.is_account_member(account_id,'viewer'))
with check(user_id=(select auth.uid()) and public.is_account_member(account_id,'viewer'));
create or replace function public.internal_chat_unread(p_account uuid)
returns table(conversation_key text, unread_count bigint)
language sql stable security invoker set search_path='' as $$
 select case when m.recipient_id is null then 'general' else m.sender_id::text end, count(*)
 from public.internal_chat_messages m
 left join public.internal_chat_reads r on r.account_id=m.account_id and r.user_id=(select auth.uid())
 and r.conversation_key=case when m.recipient_id is null then 'general' else m.sender_id::text end
 where m.account_id=p_account and m.sender_id<>(select auth.uid())
 and (m.recipient_id is null or m.recipient_id=(select auth.uid()))
 and (r.read_through is null or m.created_at>r.read_through)
 group by 1;
$$;
revoke all on function public.internal_chat_unread(uuid) from public,anon;
grant execute on function public.internal_chat_unread(uuid) to authenticated;
create or replace function public.internal_chat_mark_read(p_account uuid,p_peer text,p_through timestamptz)
returns void language sql security invoker set search_path='' as $$
 insert into public.internal_chat_reads(account_id,user_id,conversation_key,read_through)
 values(p_account,(select auth.uid()),p_peer,least(p_through,now()))
 on conflict(account_id,user_id,conversation_key) do update set read_through=greatest(internal_chat_reads.read_through,excluded.read_through);
$$;
revoke all on function public.internal_chat_mark_read(uuid,text,timestamptz) from public,anon;
grant execute on function public.internal_chat_mark_read(uuid,text,timestamptz) to authenticated;
