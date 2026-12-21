do $$
declare p record;
begin
 for p in select pipeline_id, position from public.pipeline_stages where name='Sin respuesta' loop
  if not exists(select 1 from public.pipeline_stages where pipeline_id=p.pipeline_id and name='Derivar - Sin respuesta') then
   update public.pipeline_stages set position=position+1 where pipeline_id=p.pipeline_id and position>p.position;
   insert into public.pipeline_stages(pipeline_id,name,position,color,deal_status) values(p.pipeline_id,'Derivar - Sin respuesta',p.position+1,'#f97316','open');
  end if;
 end loop;
end $$;
