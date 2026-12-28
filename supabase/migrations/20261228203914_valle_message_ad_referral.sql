alter table public.messages add column if not exists ad_referral jsonb;
create index if not exists messages_first_ad_referral_idx on public.messages (conversation_id, created_at, id) where sender_type = 'customer' and ad_referral is not null;
