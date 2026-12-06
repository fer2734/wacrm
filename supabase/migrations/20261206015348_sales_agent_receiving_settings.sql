ALTER TABLE public.accounts ADD COLUMN IF NOT EXISTS sales_paused_assignees uuid[] NOT NULL DEFAULT ARRAY[]::uuid[];

CREATE OR REPLACE FUNCTION public.set_sales_agent_receiving(p_account_id uuid,p_actor_id uuid,p_target_id uuid,p_enabled boolean)
RETURNS uuid[] LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_paused uuid[];
BEGIN
 SELECT sales_paused_assignees INTO v_paused FROM public.accounts WHERE id=p_account_id FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE account_id=p_account_id AND user_id=p_actor_id AND account_role IN ('owner','admin')) THEN
   RAISE EXCEPTION 'No autorizado' USING ERRCODE='42501';
 END IF;
 IF p_enabled IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE account_id=p_account_id AND user_id=p_target_id AND account_role='agent') THEN
   RAISE EXCEPTION 'El destinatario debe ser un asesor' USING ERRCODE='22023';
 END IF;
 v_paused := array_remove(v_paused,p_target_id);
 IF NOT p_enabled THEN v_paused := array_append(v_paused,p_target_id); END IF;
 UPDATE public.accounts SET sales_paused_assignees=v_paused WHERE id=p_account_id;
 RETURN v_paused;
END $$;
REVOKE ALL ON FUNCTION public.set_sales_agent_receiving(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_sales_agent_receiving(uuid,uuid,uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.assign_next_sales_agent(p_account_id uuid,p_conversation_id uuid,p_summary text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE v_last uuid; v_next uuid; v_paused uuid[]; c public.conversations%ROWTYPE;
BEGIN
 SELECT sales_last_assignee,sales_paused_assignees INTO v_last,v_paused FROM public.accounts WHERE id=p_account_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
 SELECT * INTO c FROM public.conversations WHERE id=p_conversation_id AND account_id=p_account_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conversation not found'; END IF;
 IF c.assigned_agent_id IS NOT NULL THEN RETURN c.assigned_agent_id; END IF;
 SELECT p.user_id INTO v_next FROM public.profiles p WHERE p.account_id=p_account_id
   AND p.account_role='agent' AND NOT (p.user_id=ANY(v_paused))
 ORDER BY CASE WHEN v_last IS NULL OR p.user_id>v_last THEN 0 ELSE 1 END,p.user_id LIMIT 1;
 IF v_next IS NOT NULL THEN
   UPDATE public.accounts SET sales_last_assignee=v_next WHERE id=p_account_id;
 END IF;
 UPDATE public.conversations SET assigned_agent_id=v_next,status='pending',ai_autoreply_disabled=true,
   ai_handoff_summary=COALESCE(NULLIF(btrim(p_summary),''),ai_handoff_summary) WHERE id=c.id;
 RETURN v_next;
END $$;
REVOKE ALL ON FUNCTION public.assign_next_sales_agent(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assign_next_sales_agent(uuid,uuid,text) TO service_role;
