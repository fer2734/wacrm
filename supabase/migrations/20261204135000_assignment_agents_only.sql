-- Manual CRM assignment: only operational agents may receive clients.
create or replace function public.assign_crm_conversation_to_agent(p_conversation_id uuid,p_target_user_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_account uuid; v_role text; v_assignee uuid; v_admin boolean;
begin
 select p.account_id,p.account_role::text into v_account,v_role from public.profiles p where p.user_id=v_actor;
 v_admin:=coalesce(v_role in ('owner','admin'),false);
 if not v_admin and not public.can_transfer_own_crm() then raise exception 'No autorizado' using errcode='42501'; end if;
 if (p_target_user_id is null and not v_admin) or (p_target_user_id is not null and (not v_admin and p_target_user_id=v_actor or not exists(select 1 from public.profiles p where p.user_id=p_target_user_id and p.account_id=v_account and p.account_role='agent'))) then
  raise exception 'El destinatario debe ser un asesor' using errcode='22023';
 end if;
 select c.assigned_agent_id into v_assignee from public.conversations c where c.id=p_conversation_id and c.account_id=v_account for update;
 if not found or (not v_admin and v_assignee is distinct from v_actor) then raise exception 'No autorizado para este cliente' using errcode='42501'; end if;
 update public.conversations set assigned_agent_id=p_target_user_id where id=p_conversation_id and account_id=v_account returning assigned_agent_id into v_assignee;
 if v_assignee is distinct from p_target_user_id then raise exception 'No se pudo asignar el cliente'; end if;
 return v_assignee;
end $$;
revoke all on function public.assign_crm_conversation_to_agent(uuid,uuid) from public,anon;
grant execute on function public.assign_crm_conversation_to_agent(uuid,uuid) to authenticated;
-- Old clients must also reject administrator targets.
create or replace function public.transfer_own_crm_conversation(p_conversation_id uuid,p_target_user_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if not public.can_transfer_own_crm() then raise exception 'No autorizado' using errcode='42501'; end if;
 return public.assign_crm_conversation_to_agent(p_conversation_id,p_target_user_id);
end $$;
revoke all on function public.transfer_own_crm_conversation(uuid,uuid) from public,anon;
grant execute on function public.transfer_own_crm_conversation(uuid,uuid) to authenticated;
