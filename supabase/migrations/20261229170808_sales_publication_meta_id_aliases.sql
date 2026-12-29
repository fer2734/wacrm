-- Additional confirmed Meta identifiers share the original rule and its advisor pool.
ALTER TABLE public.sales_publication_routes ADD CONSTRAINT sales_publication_routes_account_route_uq UNIQUE (account_id,id);
CREATE TABLE public.sales_publication_route_aliases (
 account_id uuid NOT NULL,
 route_id uuid NOT NULL,
 source_type text NOT NULL CHECK (source_type IN ('ad','post')),
 source_id text NOT NULL CHECK (char_length(source_id) BETWEEN 1 AND 128),
 PRIMARY KEY (account_id,source_type,source_id),
 FOREIGN KEY (account_id,route_id) REFERENCES public.sales_publication_routes(account_id,id) ON DELETE CASCADE
);
CREATE INDEX sales_publication_route_aliases_route_idx ON public.sales_publication_route_aliases(account_id,route_id);
ALTER TABLE public.sales_publication_route_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_publication_route_aliases FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.sales_publication_route_aliases TO service_role;

CREATE OR REPLACE FUNCTION public.assign_next_sales_agent(p_account_id uuid, p_conversation_id uuid, p_summary text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_last uuid; v_next uuid; v_paused uuid[]; c public.conversations%ROWTYPE;
 v_origin jsonb; v_alias_route_id uuid; r public.sales_publication_routes%ROWTYPE;
BEGIN
 SELECT sales_last_assignee,sales_paused_assignees INTO v_last,v_paused FROM public.accounts WHERE id=p_account_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
 SELECT * INTO c FROM public.conversations WHERE id=p_conversation_id AND account_id=p_account_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Conversation not found'; END IF;
 IF c.assigned_agent_id IS NOT NULL THEN RETURN c.assigned_agent_id; END IF;
 SELECT m.ad_referral INTO v_origin FROM public.messages m
 WHERE m.conversation_id=c.id AND m.sender_type='customer' AND m.ad_referral IS NOT NULL
 ORDER BY m.created_at,m.id LIMIT 1;
 IF v_origin IS NOT NULL THEN
   SELECT pa.route_id INTO v_alias_route_id FROM public.sales_publication_route_aliases pa
   WHERE pa.account_id=p_account_id AND pa.source_type=v_origin->>'source_type' AND pa.source_id=v_origin->>'source_id';
   SELECT * INTO r FROM public.sales_publication_routes pr
   WHERE pr.account_id=p_account_id AND (
     (pr.source_id IS NOT NULL AND pr.source_type=v_origin->>'source_type' AND pr.source_id=v_origin->>'source_id')
     OR pr.id=v_alias_route_id
     OR (pr.source_url IS NOT NULL AND public.sales_publication_url_key(pr.source_url)=public.sales_publication_url_key(v_origin->>'source_url'))
   ) ORDER BY CASE WHEN pr.source_id IS NOT NULL AND pr.source_type=v_origin->>'source_type' AND pr.source_id=v_origin->>'source_id' THEN 0
                   WHEN pr.id=v_alias_route_id THEN 1
                   WHEN pr.source_id IS NULL THEN 2 ELSE 3 END,pr.id LIMIT 1 FOR UPDATE;
 END IF;
 IF r.id IS NOT NULL THEN
   v_last:=r.last_assignee;
   SELECT p.user_id INTO v_next FROM public.profiles p WHERE p.account_id=p_account_id
    AND p.account_role='agent' AND p.user_id=ANY(r.enabled_assignees)
   ORDER BY CASE WHEN v_last IS NULL OR p.user_id>v_last THEN 0 ELSE 1 END,p.user_id LIMIT 1;
   IF v_next IS NOT NULL THEN UPDATE public.sales_publication_routes SET last_assignee=v_next WHERE id=r.id; END IF;
 ELSE
   SELECT p.user_id INTO v_next FROM public.profiles p WHERE p.account_id=p_account_id
    AND p.account_role='agent' AND NOT (p.user_id=ANY(COALESCE(v_paused,ARRAY[]::uuid[])))
   ORDER BY CASE WHEN v_last IS NULL OR p.user_id>v_last THEN 0 ELSE 1 END,p.user_id LIMIT 1;
   IF v_next IS NOT NULL THEN UPDATE public.accounts SET sales_last_assignee=v_next WHERE id=p_account_id; END IF;
 END IF;
 UPDATE public.conversations SET assigned_agent_id=v_next,status='pending',ai_autoreply_disabled=true,
  ai_handoff_summary=COALESCE(NULLIF(btrim(p_summary),''),ai_handoff_summary) WHERE id=c.id;
 RETURN v_next;
END $function$;
REVOKE ALL ON FUNCTION public.assign_next_sales_agent(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assign_next_sales_agent(uuid,uuid,text) TO service_role;
