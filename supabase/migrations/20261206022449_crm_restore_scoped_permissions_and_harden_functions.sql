-- Restore only the worker columns needed for agenda email delivery.
GRANT SELECT (id,user_id,account_id,title,starts_at,email_alarm_fired_for,completed), UPDATE (email_alarm_fired_for) ON public.advisor_tasks TO service_role;
-- Restore the application operations protected by existing account-scoped RLS policies.
GRANT SELECT,INSERT,UPDATE,DELETE ON public.broadcasts,public.broadcast_recipients,public.automations,public.automation_steps TO authenticated,service_role;
GRANT SELECT ON public.automation_logs TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.automation_logs,public.automation_pending_executions TO service_role;
-- Do not expose API key hashes to clients.
GRANT SELECT (id,account_id,name,key_prefix,scopes,last_used_at,expires_at,revoked_at,created_at), INSERT (account_id,created_by,name,key_prefix,key_hash,scopes,expires_at), UPDATE (revoked_at) ON public.api_keys TO authenticated;
GRANT SELECT ON public.api_keys TO service_role;
GRANT UPDATE (last_used_at) ON public.api_keys TO service_role;
-- Pin search paths for pure utility and timestamp trigger functions.
ALTER FUNCTION public._bcast_cols_for_status(text) SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_ai_configs_updated_at() SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_ai_knowledge_documents_updated_at() SET search_path = pg_catalog, public;
ALTER FUNCTION public.update_updated_at_column() SET search_path = pg_catalog, public;
-- Trigger functions cannot be invoked as ordinary RPCs and do not need client grants.
REVOKE EXECUTE ON FUNCTION public.broadcast_recipient_aggregate_trigger(),public.handle_new_user(),public.notify_conversation_assigned() FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.touch_presence(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.touch_presence(text) TO authenticated;
