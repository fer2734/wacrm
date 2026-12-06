-- Preserve RLS policy semantics while evaluating the authenticated user once per query.
DO $$
DECLARE r record; stmt text;
BEGIN
 FOR r IN SELECT tablename,policyname,qual,with_check FROM pg_policies WHERE schemaname='public' AND (tablename,policyname) IN (
 ('contact_aliases','my_contact_aliases'),('contacts','contacts_assigned_agent_scope'),('conversations','conversations_assigned_agent_scope'),('deals','deals_assigned_agent_scope'),('notifications','notifications_select'),('notifications','notifications_update'),('private_wa_leads','private_leads_mark_read'),('profiles','profiles_select'),('profiles','profiles_update'),('user_preferences','my_user_preferences'))
 LOOP
 stmt:=format('ALTER POLICY %I ON public.%I',r.policyname,r.tablename);
 IF r.qual IS NOT NULL THEN stmt:=stmt||' USING ('||replace(r.qual,'auth.uid()','(select auth.uid())')||')'; END IF;
 IF r.with_check IS NOT NULL THEN stmt:=stmt||' WITH CHECK ('||replace(r.with_check,'auth.uid()','(select auth.uid())')||')'; END IF;
 EXECUTE stmt;
 END LOOP;
END $$;
-- Reprompt after five minutes and hand off after another five, preserving the race checks.
CREATE OR REPLACE FUNCTION public.claim_idle_sales_runs()
RETURNS SETOF public.flow_runs LANGUAGE sql SET search_path=public AS $$
 update public.flow_runs set status='handed_off',ended_at=now(),end_reason='idle_after_reminder'
 where id in (
 select r.id from public.flow_runs r join public.flows f on f.id=r.flow_id
 join public.conversations c on c.id=r.conversation_id and c.account_id=r.account_id
 join public.flow_nodes n on n.flow_id=r.flow_id and n.node_key=r.current_node_key
 join public.messages m on m.id=r.last_prompt_message_id and m.conversation_id=c.id
 where r.status='active' and f.status='active' and f.trigger_config->>'sales_intake'='true'
 and n.node_type in ('send_buttons','send_list','collect_input') and c.assigned_agent_id is null and not coalesce(c.ai_autoreply_disabled,false)
 and r.idle_reminder_seq=r.transition_seq and r.idle_reminder_sent_at<=now()-interval '5 minutes'
 and r.idle_reminder_basis<=now()-interval '10 minutes'
 and r.idle_reminder_basis=greatest(r.last_advanced_at,m.created_at,c.last_inbound_at,(select max(i.created_at) from public.messages i where i.conversation_id=c.id and i.sender_type='customer'))
 order by r.idle_reminder_sent_at for update of r skip locked limit 25
 ) returning *;
$$;
REVOKE ALL ON FUNCTION public.claim_idle_sales_runs() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_idle_sales_runs() TO service_role;
-- Do not promise immediate human availability when automatic routing is paused.
UPDATE public.flow_nodes n SET config=jsonb_set(n.config,'{text}',to_jsonb('¡Gracias, {{vars.nombre}}! Ya registramos tu consulta. Nuestro equipo de Valle Automotores continuará la atención cuando esté disponible.'::text))
FROM public.flows f WHERE n.flow_id=f.id AND f.status='active' AND f.trigger_config->>'sales_intake'='true' AND n.node_key='despedida' AND n.config->>'text'='¡Gracias, {{vars.nombre}}! Ya registramos tu consulta y la vamos a derivar a un asesor de Valle Automotores para continuar la atención.';
