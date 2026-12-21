CREATE OR REPLACE FUNCTION public.valle_sales_event(p_account uuid, p_key text, p_action text, p_month text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m date:=date_trunc('month',now() at time zone 'America/Argentina/Buenos_Aires')::date;
 v_stamp timestamptz:=now();
begin
 if not public.valle_client_access(p_account,p_key) then raise exception 'Sin acceso';end if;
 if p_action='history' then return (select coalesce(jsonb_agg(jsonb_build_object('when',e.happened,'month',e.month_key,'by',p.full_name) order by e.id desc),'[]') from public.valle_sales_events e left join public.profiles p on p.user_id=e.actor and p.account_id=e.account_id where e.account_id=p_account and e.ref=p_key and e.action='month' and (left(p_key,2)='c:' or e.actor=auth.uid()));end if;
 if p_month is not null and (p_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' or p_month<to_char(m,'YYYY-MM') or p_month>to_char(m+interval '12 months','YYYY-MM')) then raise exception 'Mes fuera de rango'; end if;
 insert into public.valle_sales_events(account_id,actor,ref,action,month_key) values(p_account,auth.uid(),p_key,p_action,p_month);
 if p_action='attempt' then
   if left(p_key,2)='c:' then
     update public.deals d
     set stage_reviewed_at=v_stamp
     where d.account_id=p_account
       and d.contact_id=substring(p_key from 3)::uuid
       and d.stage_id is not null
       and exists(select 1 from public.pipelines p where p.id=d.pipeline_id and p.account_id=p_account and p.name='Embudo de ventas')
       and exists(select 1 from public.profiles u where u.account_id=p_account and u.user_id=auth.uid() and
         (u.account_role in ('owner','admin') or (u.account_role='agent' and exists(select 1 from public.conversations c
           where c.id=d.conversation_id and c.account_id=p_account and c.contact_id=d.contact_id and c.assigned_agent_id=u.user_id))));
   elsif left(p_key,2)='p:' then
     update public.private_wa_chats w
     set stage_reviewed_at=v_stamp
     where w.account_id=p_account and w.user_id=auth.uid() and w.linked_number=split_part(p_key,':',2)
       and w.chat_id=substring(p_key from length(w.linked_number)+4)
       and w.stage_confirmed and w.stage<>'Sin estado';
   end if;
 end if;
 return 'true';
end $function$;
