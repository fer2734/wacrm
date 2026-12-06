GRANT SELECT,INSERT,UPDATE,DELETE ON public.ai_configs TO service_role;
REVOKE SELECT,INSERT,UPDATE,DELETE ON public.ai_configs FROM anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.ai_knowledge_documents,public.ai_knowledge_chunks TO authenticated,service_role;
GRANT SELECT ON public.ai_usage_log TO authenticated;
GRANT SELECT,INSERT ON public.ai_usage_log TO service_role;
