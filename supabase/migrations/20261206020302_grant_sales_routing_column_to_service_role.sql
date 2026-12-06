-- The API's service role may update only the new routing column.
GRANT UPDATE (sales_paused_assignees) ON public.accounts TO service_role;
