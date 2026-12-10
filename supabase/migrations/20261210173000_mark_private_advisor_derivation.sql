-- Mark only transfers performed from the designated advisors' private inbox.
alter table public.conversations add column if not exists private_derivation_at timestamptz;
do $migration$
declare definition text; marker text := ' return conv_id;';
begin
 select pg_get_functiondef('public.transfer_private_wa_contact(uuid,text,uuid)'::regprocedure) into definition;
 if strpos(definition,'private_derivation_at')=0 then
  if strpos(definition,marker)=0 then raise exception 'Unexpected transfer function'; end if;
  execute replace(definition,marker,' if public.can_transfer_own_crm() then
  update public.conversations set private_derivation_at=assigned_at where id=conv_id and account_id=aid and assigned_agent_id=p_target_user_id;
 end if;
 return conv_id;');
 end if;
end $migration$;
