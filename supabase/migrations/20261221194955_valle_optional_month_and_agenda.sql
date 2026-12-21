CREATE OR REPLACE FUNCTION public.valle_require_stage_note()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare label text;
begin
 if auth.uid() is null or auth.role() is distinct from 'authenticated' then return new;end if;
 if tg_table_name='deals' then
  if tg_op='UPDATE' and new.stage_id is not distinct from old.stage_id then return new;end if;
  select name into label from public.pipeline_stages where id=new.stage_id;
 elsif tg_table_name='contacts' then
  if new.sales_stage_id is not distinct from old.sales_stage_id then return new;end if;
  select name into label from public.pipeline_stages where id=new.sales_stage_id;
 else
  if tg_op='UPDATE' and new.stage is not distinct from old.stage and new.stage_confirmed is not distinct from old.stage_confirmed then return new;end if;
  if not new.stage_confirmed then return new;end if;
  label=new.stage;
 end if;
 if label in ('No interesado','Seguimiento futuro','Próximo a cierre') and coalesce(current_setting('valle.stage_note',true),'')!~'[^[:space:]]' then raise exception 'Nota obligatoria para esta etapa';end if;
 return new;
end $function$;
