-- Restricted self-transfer permission for the two designated CRM agents.
create or replace function public.can_transfer_own_crm()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.user_id=(select auth.uid())
 and p.account_role='agent' and p.account_id='b16cd4cb-2330-444a-a97e-c4e11c2b104b'::uuid
 and p.user_id in ('b64db5cb-ee07-41f0-89ca-6bd9e381bfb8'::uuid,'4e19cc62-ab46-449c-9235-4279c7c0d7b9'::uuid));
$$;
revoke all on function public.can_transfer_own_crm() from public,anon;
grant execute on function public.can_transfer_own_crm() to authenticated;
create or replace function public.transfer_own_crm_conversation(p_conversation_id uuid,p_target_user_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid := auth.uid(); v_account uuid; v_assignee uuid;
begin
 if not public.can_transfer_own_crm() then raise exception 'No autorizado' using errcode='42501'; end if;
 select p.account_id into v_account from public.profiles p where p.user_id=v_actor;
 if p_target_user_id is null or p_target_user_id=v_actor or not exists(select 1 from public.profiles p where p.user_id=p_target_user_id and p.account_id=v_account and p.account_role in ('owner','admin','agent')) then
  raise exception 'Asesor inválido' using errcode='22023';
 end if;
 select c.assigned_agent_id into v_assignee from public.conversations c where c.id=p_conversation_id and c.account_id=v_account for update;
 if not found or v_assignee is distinct from v_actor then raise exception 'Solo podés reasignar tus propios clientes' using errcode='42501'; end if;
 update public.conversations set assigned_agent_id=p_target_user_id where id=p_conversation_id and account_id=v_account returning assigned_agent_id into v_assignee;
 if v_assignee is distinct from p_target_user_id then raise exception 'No se pudo reasignar el cliente'; end if;
 return v_assignee;
end $$;
revoke all on function public.transfer_own_crm_conversation(uuid,uuid) from public,anon;
grant execute on function public.transfer_own_crm_conversation(uuid,uuid) to authenticated;
