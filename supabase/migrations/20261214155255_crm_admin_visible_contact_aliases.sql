create policy contact_aliases_admin_read on public.contact_aliases for select to authenticated using (
 exists (select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.account_id=contact_aliases.account_id and p.account_role in ('owner','admin'))
);
create or replace function public.crm_visible_contact_aliases(p_account uuid)
returns table(contact_id uuid,alias text)
language sql stable security invoker set search_path='' as $$
 select distinct on (a.contact_id) a.contact_id,a.alias
 from public.contact_aliases a
 left join public.conversations c on c.account_id=a.account_id and c.contact_id=a.contact_id
 where a.account_id=p_account and length(trim(a.alias))>0
 order by a.contact_id,(a.user_id=(select auth.uid())) desc,(a.user_id=c.assigned_agent_id) desc nulls last,a.user_id
$$;
revoke all on function public.crm_visible_contact_aliases(uuid) from public,anon,authenticated;
grant execute on function public.crm_visible_contact_aliases(uuid) to authenticated;