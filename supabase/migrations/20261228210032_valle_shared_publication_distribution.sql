-- Account-scoped publication rules; no direct client access.
CREATE TABLE public.sales_publication_routes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
 label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 250),
 source_type text CHECK (source_type IN ('ad','post')),
 source_id text CHECK (char_length(source_id) BETWEEN 1 AND 128),
 source_url text CHECK (char_length(source_url) BETWEEN 1 AND 2048),
 enabled_assignees uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
 last_assignee uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((source_id IS NOT NULL AND source_type IS NOT NULL) OR (source_id IS NULL AND source_url IS NOT NULL))
);
CREATE UNIQUE INDEX sales_publication_routes_id_uq ON public.sales_publication_routes(account_id,source_type,source_id) WHERE source_id IS NOT NULL;
CREATE UNIQUE INDEX sales_publication_routes_url_uq ON public.sales_publication_routes(account_id,source_url) WHERE source_id IS NULL;
ALTER TABLE public.sales_publication_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_publication_routes FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.sales_publication_routes TO service_role;

CREATE FUNCTION public.can_manage_sales_distribution(p_account_id uuid,p_actor_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT EXISTS (
   SELECT 1 FROM public.profiles p WHERE p.account_id=p_account_id AND p.user_id=p_actor_id
   AND (p.account_role IN ('owner','admin') OR (
     p.account_id='b16cd4cb-2330-444a-a97e-c4e11c2b104b'::uuid AND p.account_role='agent'
     AND p.user_id IN ('b64db5cb-ee07-41f0-89ca-6bd9e381bfb8'::uuid,'4e19cc62-ab46-449c-9235-4279c7c0d7b9'::uuid)
   ))
 );
$$;
REVOKE ALL ON FUNCTION public.can_manage_sales_distribution(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_sales_distribution(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.set_sales_agent_receiving(p_account_id uuid,p_actor_id uuid,p_target_id uuid,p_enabled boolean)
RETURNS uuid[] LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_paused uuid[];
BEGIN
 SELECT sales_paused_assignees INTO v_paused FROM public.accounts WHERE id=p_account_id FOR UPDATE;
 IF NOT FOUND OR NOT public.can_manage_sales_distribution(p_account_id,p_actor_id) THEN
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

CREATE FUNCTION public.list_sales_publication_origins(p_account_id uuid,p_actor_id uuid)
RETURNS TABLE(ref_key text,source_type text,source_id text,source_url text,label text,message_count bigint)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF NOT public.can_manage_sales_distribution(p_account_id,p_actor_id) THEN
   RAISE EXCEPTION 'No autorizado' USING ERRCODE='42501';
 END IF;
 RETURN QUERY WITH refs AS (
   SELECT m.created_at, m.id,
     m.ad_referral->>'source_type' AS st, NULLIF(m.ad_referral->>'source_id','') AS sid,
     NULLIF(m.ad_referral->>'source_url','') AS surl,
     left(COALESCE(NULLIF(m.ad_referral->>'headline',''),NULLIF(m.ad_referral->>'body',''),'Publicación de Meta'),250) AS title
   FROM public.messages m JOIN public.conversations c ON c.id=m.conversation_id
   WHERE c.account_id=p_account_id AND m.sender_type='customer' AND m.ad_referral IS NOT NULL
     AND m.ad_referral->>'source_type' IN ('ad','post')
 ), keyed AS (
   SELECT *, CASE WHEN sid IS NOT NULL THEN st||':'||sid WHEN surl IS NOT NULL THEN 'url:'||surl END AS k
   FROM refs
 ), latest AS (
   SELECT DISTINCT ON (k) k,st,sid,surl,title,count(*) OVER (PARTITION BY k) AS n,created_at
   FROM keyed WHERE k IS NOT NULL ORDER BY k,created_at DESC,id DESC
 )
 SELECT k,st,sid,surl,title,n FROM latest ORDER BY created_at DESC LIMIT 150;
END $$;
REVOKE ALL ON FUNCTION public.list_sales_publication_origins(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_sales_publication_origins(uuid,uuid) TO service_role;

CREATE FUNCTION public.create_sales_publication_route(p_account_id uuid,p_actor_id uuid,p_label text,p_source_type text,p_source_id text,p_source_url text,p_assignees uuid[])
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 PERFORM 1 FROM public.accounts WHERE id=p_account_id FOR UPDATE;
 IF NOT FOUND OR NOT public.can_manage_sales_distribution(p_account_id,p_actor_id) THEN
   RAISE EXCEPTION 'No autorizado' USING ERRCODE='42501';
 END IF;
 IF p_assignees IS NULL OR cardinality(p_assignees)=0 OR EXISTS(
   SELECT 1 FROM unnest(p_assignees) x(id) WHERE x.id IS NULL OR NOT EXISTS(
    SELECT 1 FROM public.profiles p WHERE p.user_id=x.id AND p.account_id=p_account_id AND p.account_role='agent'
   )
 ) THEN RAISE EXCEPTION 'Seleccioná asesores de esta cuenta' USING ERRCODE='22023'; END IF;
 INSERT INTO public.sales_publication_routes(account_id,label,source_type,source_id,source_url,enabled_assignees)
 VALUES(p_account_id,p_label,p_source_type,p_source_id,p_source_url,ARRAY(SELECT DISTINCT x FROM unnest(p_assignees) x))
 RETURNING id INTO v_id;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.create_sales_publication_route(uuid,uuid,text,text,text,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_sales_publication_route(uuid,uuid,text,text,text,text,uuid[]) TO service_role;

CREATE FUNCTION public.set_sales_publication_receiving(p_account_id uuid,p_actor_id uuid,p_route_id uuid,p_target_id uuid,p_enabled boolean)
RETURNS uuid[] LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_agents uuid[];
BEGIN
 PERFORM 1 FROM public.accounts WHERE id=p_account_id FOR UPDATE;
 IF NOT FOUND OR NOT public.can_manage_sales_distribution(p_account_id,p_actor_id) THEN
  RAISE EXCEPTION 'No autorizado' USING ERRCODE='42501';
 END IF;
 IF p_enabled IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.account_id=p_account_id AND p.user_id=p_target_id AND p.account_role='agent') THEN
  RAISE EXCEPTION 'El destinatario debe ser un asesor' USING ERRCODE='22023';
 END IF;
 SELECT enabled_assignees INTO v_agents FROM public.sales_publication_routes WHERE id=p_route_id AND account_id=p_account_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Publicación inexistente' USING ERRCODE='22023'; END IF;
 v_agents:=array_remove(v_agents,p_target_id);
 IF p_enabled THEN v_agents:=array_append(v_agents,p_target_id); END IF;
 UPDATE public.sales_publication_routes SET enabled_assignees=v_agents WHERE id=p_route_id AND account_id=p_account_id;
 RETURN v_agents;
END $$;
REVOKE ALL ON FUNCTION public.set_sales_publication_receiving(uuid,uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_sales_publication_receiving(uuid,uuid,uuid,uuid,boolean) TO service_role;

CREATE FUNCTION public.remove_sales_publication_route(p_account_id uuid,p_actor_id uuid,p_route_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.accounts WHERE id=p_account_id FOR UPDATE;
 IF NOT FOUND OR NOT public.can_manage_sales_distribution(p_account_id,p_actor_id) THEN
  RAISE EXCEPTION 'No autorizado' USING ERRCODE='42501';
 END IF;
 DELETE FROM public.sales_publication_routes WHERE id=p_route_id AND account_id=p_account_id;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.remove_sales_publication_route(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.remove_sales_publication_route(uuid,uuid,uuid) TO service_role;

-- Protect confirmed attribution against direct client edits while permitting all existing message operations.
CREATE FUNCTION public.protect_message_ad_referral()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF current_user IN ('anon','authenticated') THEN
   IF TG_OP='INSERT' THEN
     IF NEW.ad_referral IS NOT NULL THEN RAISE EXCEPTION 'Origen reservado a Meta' USING ERRCODE='42501'; END IF;
   ELSIF NEW.ad_referral IS DISTINCT FROM OLD.ad_referral THEN
     RAISE EXCEPTION 'Origen reservado a Meta' USING ERRCODE='42501';
   END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protect_message_ad_referral() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER protect_message_ad_referral BEFORE INSERT OR UPDATE OF ad_referral ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.protect_message_ad_referral();

-- Preserve the existing centralized handoff and lock order. An identified rule
-- is exclusive, even if its pool is empty. General pause applies only to general.
CREATE OR REPLACE FUNCTION public.assign_next_sales_agent(p_account_id uuid,p_conversation_id uuid,p_summary text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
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
     OR (pr.source_id IS NULL AND pr.source_url=v_origin->>'source_url')
   ) ORDER BY (pr.source_id IS NOT NULL) DESC,pr.id LIMIT 1 FOR UPDATE;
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
END $$;
REVOKE ALL ON FUNCTION public.assign_next_sales_agent(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.assign_next_sales_agent(uuid,uuid,text) TO service_role;
