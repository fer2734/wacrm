-- Private chat bot state, protected by existing per-owner row policies.
ALTER TABLE public.private_wa_chats ADD COLUMN IF NOT EXISTS bot_state jsonb;
ALTER TABLE public.private_wa_chats ADD COLUMN IF NOT EXISTS bot_revision integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS private_wa_bot_active_idx ON public.private_wa_chats(account_id,user_id,linked_number) WHERE bot_state->>'status'='active';
