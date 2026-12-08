-- Device subscriptions: never accessible to browser database roles.
create table public.crm_push_devices (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references auth.sessions(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  p256dh text not null,
  auth_key text not null,
  cursor_at timestamptz not null default clock_timestamp(),
  cursor_id uuid not null default '00000000-0000-0000-0000-000000000000',
  registered_at timestamptz not null default clock_timestamp()
);
alter table public.crm_push_devices enable row level security;
revoke all on public.crm_push_devices from public, anon, authenticated;
grant select, insert, update, delete on public.crm_push_devices to service_role;
create index crm_push_devices_user_idx on public.crm_push_devices(user_id);
-- Only the worker may read this function, including auth.sessions. No customer text is returned.
create function public.crm_push_pending()
returns table(endpoint text,p256dh text,auth_key text,message_id uuid,conversation_id uuid,content_type text,message_at timestamptz)
language sql stable security definer set search_path = ''
as $$
select d.endpoint,d.p256dh,d.auth_key,m.id,m.conversation_id,m.content_type,m.created_at
from public.crm_push_devices d
join auth.sessions s on s.id=d.session_id and s.user_id=d.user_id and (s.not_after is null or s.not_after>now())
join public.profiles p on p.user_id=d.user_id and p.account_id=d.account_id and p.account_role in ('agent','admin','owner')
cross join lateral (
  select msg.id,msg.conversation_id,msg.content_type,msg.created_at
  from public.messages msg join public.conversations c on c.id=msg.conversation_id
  where c.account_id=d.account_id and c.assigned_agent_id=d.user_id
    and msg.sender_type='customer'
    and (msg.created_at,msg.id)>(d.cursor_at,d.cursor_id)
    and msg.created_at>=greatest(d.registered_at,now()-interval '1 day')
    and msg.created_at<now()-interval '3 seconds'
  order by msg.created_at,msg.id limit 1
) m
order by m.created_at limit 100;
$$;
revoke all on function public.crm_push_pending() from public, anon, authenticated;
grant execute on function public.crm_push_pending() to service_role;
