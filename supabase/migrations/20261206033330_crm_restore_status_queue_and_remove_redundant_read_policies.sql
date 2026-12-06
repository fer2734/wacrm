-- Restore two remaining feature tables with scoped access.
GRANT SELECT,INSERT,UPDATE,DELETE ON public.contact_custom_values TO authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.pending_message_statuses TO service_role;
REVOKE ALL ON public.pending_message_statuses FROM PUBLIC,anon,authenticated;
-- The nine SELECT policies already cover the respective ALL policy's
-- narrower role threshold. Separate writes to avoid double read checks.
DO $$
DECLARE r record; roles_sql text; table_name text;
BEGIN
 FOREACH table_name IN ARRAY ARRAY['account_invitations','automation_steps','broadcast_recipients','contact_custom_values','contact_tags','flow_nodes','message_reactions','messages','pipeline_stages']
 LOOP
  SELECT * INTO r FROM pg_policies WHERE schemaname='public' AND tablename=table_name AND policyname=table_name||'_modify' AND cmd='ALL';
  IF NOT FOUND THEN CONTINUE; END IF;
  IF r.qual IS NULL OR r.with_check IS NULL OR r.permissive<>'PERMISSIVE' OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=table_name AND policyname=table_name||'_select' AND cmd='SELECT' AND permissive='PERMISSIVE') THEN RAISE EXCEPTION 'Unexpected policy structure for %',table_name; END IF;
  SELECT string_agg(CASE WHEN role_name='public' THEN 'PUBLIC' ELSE quote_ident(role_name) END,',') INTO roles_sql FROM unnest(r.roles) AS u(role_name);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO %s WITH CHECK (%s)',table_name||'_modify_insert',table_name,roles_sql,r.with_check);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO %s USING (%s) WITH CHECK (%s)',table_name||'_modify_update',table_name,roles_sql,r.qual,r.with_check);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO %s USING (%s)',table_name||'_modify_delete',table_name,roles_sql,r.qual);
  EXECUTE format('DROP POLICY %I ON public.%I',r.policyname,table_name);
 END LOOP;
END $$;
