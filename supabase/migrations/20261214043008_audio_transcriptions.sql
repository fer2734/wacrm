create table public.audio_transcriptions (
 account_id uuid not null references public.accounts(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 source_key text not null check (char_length(source_key) = 64),
 audio_sha256 text not null check (char_length(audio_sha256) = 64),
 original_text text not null check (char_length(original_text) <= 24000),
 corrected_text text check (char_length(corrected_text) <= 24000),
 model_version text not null default 'base-es-valle-v2',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key(account_id,user_id,source_key)
);
alter table public.audio_transcriptions enable row level security;
revoke all on public.audio_transcriptions from public, anon, authenticated;
grant select, insert, update on public.audio_transcriptions to authenticated;
grant all on public.audio_transcriptions to service_role;
create policy audio_transcriptions_select on public.audio_transcriptions for select to authenticated using ((select auth.uid())=user_id and public.is_account_member(account_id,'agent'::public.account_role_enum));
create policy audio_transcriptions_insert on public.audio_transcriptions for insert to authenticated with check ((select auth.uid())=user_id and public.is_account_member(account_id,'agent'::public.account_role_enum));
create policy audio_transcriptions_update on public.audio_transcriptions for update to authenticated using ((select auth.uid())=user_id and public.is_account_member(account_id,'agent'::public.account_role_enum)) with check ((select auth.uid())=user_id and public.is_account_member(account_id,'agent'::public.account_role_enum));
create index audio_transcriptions_content_lookup on public.audio_transcriptions(account_id,user_id,audio_sha256);
