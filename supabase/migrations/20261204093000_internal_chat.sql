-- Independent team chat. No existing customer tables are changed.
create table if not exists public.internal_chat_messages (
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id),
 sender_id uuid not null,
 recipient_id uuid,
 body text not null default '' check (char_length(body)<=8000),
 attachment_path text unique,
 attachment_name text,
 attachment_type text check (attachment_type in ('file','audio')),
 created_at timestamptz not null default now(),
 check (recipient_id is null or recipient_id<>sender_id),
 check (length(trim(body))>0 or attachment_path is not null),
 check ((attachment_path is null and attachment_name is null and attachment_type is null) or
 (attachment_path is not null and attachment_name is not null and attachment_type is not null and
 split_part(attachment_path,'/',1)=account_id::text and split_part(attachment_path,'/',2)=sender_id::text))
);
create index if not exists internal_chat_account_time_idx on public.internal_chat_messages(account_id,created_at desc);
alter table public.internal_chat_messages enable row level security;
revoke all on public.internal_chat_messages from anon, authenticated;
grant select,insert on public.internal_chat_messages to authenticated;
drop policy if exists internal_chat_read on public.internal_chat_messages;
create policy internal_chat_read on public.internal_chat_messages for select to authenticated using (
 public.is_account_member(account_id,'viewer') and (recipient_id is null or sender_id=(select auth.uid()) or recipient_id=(select auth.uid()))
);
drop policy if exists internal_chat_send on public.internal_chat_messages;
create policy internal_chat_send on public.internal_chat_messages for insert to authenticated with check (
 sender_id=(select auth.uid()) and public.is_account_member(account_id,'viewer') and
 (recipient_id is null or exists(select 1 from public.profiles p where p.user_id=recipient_id and p.account_id=internal_chat_messages.account_id))
);
insert into storage.buckets(id,name,public,file_size_limit) values ('internal-chat','internal-chat',false,26214400) on conflict(id) do nothing;
drop policy if exists internal_chat_upload on storage.objects;
create policy internal_chat_upload on storage.objects for insert to authenticated with check (
 bucket_id='internal-chat' and (storage.foldername(name))[2]=(select auth.uid())::text
 and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.account_id::text=(storage.foldername(name))[1])
);
drop policy if exists internal_chat_attachment_read on storage.objects;
create policy internal_chat_attachment_read on storage.objects for select to authenticated using (
 bucket_id='internal-chat' and exists(select 1 from public.internal_chat_messages m where m.attachment_path=objects.name)
);
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='internal_chat_messages') then
 alter publication supabase_realtime add table public.internal_chat_messages;
 end if;
end $$;
