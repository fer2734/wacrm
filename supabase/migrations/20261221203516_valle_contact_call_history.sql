CREATE FUNCTION public.valle_call_history(p_account uuid, p_contact uuid, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k text:='c:'||p_contact::text;
begin
 if auth.uid() is null or p_account is null or p_contact is null or not public.valle_client_access(p_account,k) then
  raise exception 'Sin acceso' using errcode='42501';
 end if;
 return jsonb_build_object(
  'total',(select count(*) from public.valle_sales_events e where e.account_id=p_account and e.ref=k and e.action='attempt'),
  'rows',coalesce((select jsonb_agg(jsonb_build_object('id',e.id::text,'happened',e.happened,'advisor',p.full_name) order by e.happened desc,e.id desc)
    from (select id,happened,actor from public.valle_sales_events where account_id=p_account and ref=k and action='attempt'
      order by happened desc,id desc offset greatest(coalesce(p_offset,0),0) limit 25) e
    left join public.profiles p on p.user_id=e.actor and p.account_id=p_account),'[]'::jsonb));
end $function$;
REVOKE ALL ON FUNCTION public.valle_call_history(uuid,uuid,integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.valle_call_history(uuid,uuid,integer) TO authenticated;
