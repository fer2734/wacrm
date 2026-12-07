update public.pipeline_stages s set name=v.name,position=v.pos,color=v.color
from (values ('Nuevo','Nuevo',0,'#3b82f6'),('No responde','No responde',1,'#64748b'),('Contactado','Contactado',5,'#06b6d4'),('Interesado','Interesado',7,'#22c55e'),('Frío','Interés por confirmar',6,'#64748b'),('Tibio','Evaluando propuesta',8,'#0ea5e9'),('Caliente','Interés avanzado',9,'#8b5cf6'),('Seguimiento futuro','Seguimiento futuro',11,'#6366f1'),('Venta cerrada','Venta cerrada',12,'#15803d'),('No interesado','No interesado',13,'#dc2626')) v(old_name,name,pos,color)
where s.pipeline_id in (select id from public.pipelines where name='Embudo de ventas') and s.name=v.old_name;
insert into public.pipeline_stages(pipeline_id,name,position,color,deal_status)
select p.id,v.name,v.pos,v.color,'open' from public.pipelines p cross join (values ('No atiende llamada',2,'#64748b'),('WhatsApp enviado, sin respuesta',3,'#64748b'),('Recontacto pendiente',4,'#6366f1'),('Próximo a Cierre',10,'#7c3aed')) v(name,pos,color)
where p.name='Embudo de ventas' and not exists(select 1 from public.pipeline_stages s where s.pipeline_id=p.id and s.name=v.name);
update public.private_wa_chats set stage=case stage when 'Frío' then 'Interés por confirmar' when 'Tibio' then 'Evaluando propuesta' when 'Caliente' then 'Interés avanzado' end where stage in ('Frío','Tibio','Caliente');
