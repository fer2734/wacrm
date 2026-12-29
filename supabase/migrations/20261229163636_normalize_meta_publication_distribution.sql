-- Match stable Meta IDs first; normalize only recognized Meta publication URLs.
CREATE OR REPLACE FUNCTION public.sales_publication_url_key(p_url text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE
   WHEN btrim(p_url) ~* '^https?://(www\.|m\.|web\.)?facebook\.com/story\.php\?' AND substring(btrim(p_url) from '[?&]story_fbid=([0-9]+)(?:[&#]|$)') IS NOT NULL
     THEN 'facebook:story:' || substring(btrim(p_url) from '[?&]story_fbid=([0-9]+)(?:[&#]|$)')
   WHEN btrim(p_url) ~* '^https?://(www\.|m\.|web\.)?facebook\.com/photo\.php\?' AND substring(btrim(p_url) from '[?&]fbid=([0-9]+)(?:[&#]|$)') IS NOT NULL
     THEN 'facebook:photo:' || substring(btrim(p_url) from '[?&]fbid=([0-9]+)(?:[&#]|$)')
   WHEN btrim(p_url) ~* '^https?://(www\.)?fb\.me/[A-Za-z0-9]+/?([?#].*)?$'
     THEN 'fb.me:' || substring(btrim(p_url) from '(?i)^https?://(?:www\.)?fb\.me/([A-Za-z0-9]+)')
   WHEN btrim(p_url) ~* '^https?://(www\.)?instagram\.com/(p|reel)/[A-Za-z0-9_-]+/?([?#].*)?$'
     THEN 'instagram:' || substring(btrim(p_url) from '(?i)^https?://(?:www\.)?instagram\.com/((?:p|reel)/[A-Za-z0-9_-]+)')
   ELSE 'literal:' || btrim(p_url)
 END
$$;
REVOKE ALL ON FUNCTION public.sales_publication_url_key(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sales_publication_url_key(text) TO service_role;

CREATE OR REPLACE FUNCTION public.assign_next_sales_agent(p_account_id uuid, p_conversation_id uuid, p_summary text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_last uuid; v_next uuid; v_paused uuid[]; c public.conversations%ROWTYPE;
 v_origin jsonb; r public.sales_publication_routes%ROWTYPE;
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
   SELECT * INTO r FROM public.sales_publication_routes pr
   WHERE pr.account_id=p_account_id AND (
     (pr.source_id IS NOT NULL AND pr.source_type=v_origin->>'source_type' AND pr.source_id=v_origin->>'source_id')
     OR (pr.source_url IS NOT NULL AND public.sales_publication_url_key(pr.source_url)=public.sales_publication_url_key(v_origin->>'source_url'))
   ) ORDER BY CASE WHEN pr.source_id IS NOT NULL AND pr.source_type=v_origin->>'source_type' AND pr.source_id=v_origin->>'source_id' THEN 0
                   WHEN pr.source_id IS NULL THEN 1 ELSE 2 END,pr.id LIMIT 1 FOR UPDATE;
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
