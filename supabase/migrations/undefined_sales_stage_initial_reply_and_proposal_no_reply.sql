-- Rename the existing stage without replacing its ID, and add a separate
-- stage for proposals that have not received a reply.
do $$
declare
  target_pipeline record;
  proposal_position integer;
  definition text;
begin
  for target_pipeline in
    select distinct pl.id,pl.account_id
    from public.pipelines pl
    join public.pipeline_stages s on s.pipeline_id=pl.id
    where pl.name='Embudo de ventas'
      and s.name in ('Sin respuesta','Sin Respuesta Inicial')
  loop
    update public.pipeline_stages
       set name='Sin Respuesta Inicial'
     where pipeline_id=target_pipeline.id and name='Sin respuesta';

    if not exists (select 1 from public.pipeline_stages
                   where pipeline_id=target_pipeline.id and name='Propuesta enviada - Sin respuesta') then
      select position into strict proposal_position
        from public.pipeline_stages
       where pipeline_id=target_pipeline.id and name='Propuesta enviada';
      update public.pipeline_stages set position=position+1
       where pipeline_id=target_pipeline.id and position>proposal_position;
      insert into public.pipeline_stages (pipeline_id,name,position,color,deal_status)
      values (target_pipeline.id,'Propuesta enviada - Sin respuesta',proposal_position+1,'#ea580c','open');
    end if;

    update public.private_wa_chats set stage='Sin Respuesta Inicial'
     where account_id=target_pipeline.account_id and stage='Sin respuesta';
  end loop;

  -- Keep the pre-existing automatic reply handling for the renamed stage.
  -- Accept the legacy name as well during upgrade; no new automation is added.
  select pg_get_functiondef('public.valle_incoming_stage()'::regprocedure) into definition;
  if strpos(definition, '''Sin respuesta'',''Seguimiento futuro''') > 0 then
    execute replace(definition,
      '''Sin respuesta'',''Seguimiento futuro''',
      '''Sin respuesta'',''Sin Respuesta Inicial'',''Seguimiento futuro''');
  elsif strpos(definition, '''Sin Respuesta Inicial''') = 0 then
    raise exception 'Unexpected valle_incoming_stage definition';
  end if;
end $$;
