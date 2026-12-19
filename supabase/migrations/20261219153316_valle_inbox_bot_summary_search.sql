-- Search the latest bot intake summary, without exposing flow_runs to advisors.
CREATE INDEX IF NOT EXISTS idx_flow_runs_conversation_latest
  ON public.flow_runs(account_id, conversation_id, started_at DESC);

CREATE SCHEMA IF NOT EXISTS crm_inbox_internal;
REVOKE ALL ON SCHEMA crm_inbox_internal FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA crm_inbox_internal TO authenticated;

CREATE OR REPLACE FUNCTION crm_inbox_internal.search_bot_intake_ids(p_account_id uuid, p_query text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_admin boolean;
  v_query text := pg_catalog.translate(pg_catalog.lower(pg_catalog.btrim(p_query)), 'áéíóúü', 'aeiouu');
  v_result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_account_member(p_account_id) THEN
    RAISE EXCEPTION 'Account not available' USING ERRCODE = '42501';
  END IF;
  IF v_query IS NULL OR pg_catalog.length(v_query) < 2 OR pg_catalog.length(v_query) > 200 THEN
    RETURN '[]'::jsonb;
  END IF;
  v_admin := public.is_account_member(p_account_id, 'admin'::public.account_role_enum);

  SELECT coalesce(pg_catalog.jsonb_agg(c.id), '[]'::jsonb)
  INTO v_result
  FROM public.conversations c
  JOIN LATERAL (
    SELECT r.vars
    FROM public.flow_runs r
    WHERE r.account_id = c.account_id AND r.conversation_id = c.id
    ORDER BY r.started_at DESC
    LIMIT 1
  ) intake ON true
  WHERE c.account_id = p_account_id
    AND (c.assigned_agent_id = v_uid OR v_admin)
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_each_text(
        CASE WHEN pg_catalog.jsonb_typeof(intake.vars) = 'object' THEN intake.vars ELSE '{}'::jsonb END
      ) AS field(key, value)
      WHERE field.key IN ('nombre','localidad','tipo_vehiculo','vehiculo','marca','modelo',
        'anios','year','cilindrada','tiene_usado','vehiculo_actual','marca_usado','modelo_usado',
        'anio_usado','usado','tiene_capital','capital_efectivo','cuota','tipo_operacion',
        'operacion','capital','additional_details')
        AND pg_catalog.strpos(pg_catalog.translate(pg_catalog.lower(field.value), 'áéíóúü', 'aeiouu'), v_query) > 0
    );
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION crm_inbox_internal.search_bot_intake_ids(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION crm_inbox_internal.search_bot_intake_ids(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.search_conversation_bot_summary(p_account_id uuid, p_query text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT crm_inbox_internal.search_bot_intake_ids(p_account_id, p_query);
$$;
REVOKE ALL ON FUNCTION public.search_conversation_bot_summary(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_conversation_bot_summary(uuid,text) TO authenticated;
