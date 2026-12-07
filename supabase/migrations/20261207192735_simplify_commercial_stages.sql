DO $$
DECLARE r record;
BEGIN
 FOR r IN SELECT d.id,d.stage_reviewed_at,t.id AS target_id
 FROM public.deals d JOIN public.pipeline_stages s ON s.id=d.stage_id
 JOIN public.pipelines p ON p.id=s.pipeline_id
 JOIN (VALUES ('Interés por confirmar','Contactado'),('Evaluando propuesta','Interesado'),('Interés avanzado','Interesado'),('Recontacto pendiente','No responde'),('No atiende llamada','No responde')) m(old_name,new_name) ON s.name=m.old_name
 JOIN public.pipeline_stages t ON t.pipeline_id=s.pipeline_id AND t.name=m.new_name
 WHERE p.name='Embudo de ventas' FOR UPDATE OF d
 LOOP
  UPDATE public.deals SET stage_id=r.target_id WHERE id=r.id;
  UPDATE public.deals SET stage_reviewed_at=r.stage_reviewed_at WHERE id=r.id;
 END LOOP;
 UPDATE public.contacts c SET sales_stage_id=t.id
 FROM public.pipeline_stages s JOIN public.pipelines p ON p.id=s.pipeline_id
 JOIN (VALUES ('Interés por confirmar','Contactado'),('Evaluando propuesta','Interesado'),('Interés avanzado','Interesado'),('Recontacto pendiente','No responde'),('No atiende llamada','No responde')) m(old_name,new_name) ON s.name=m.old_name
 JOIN public.pipeline_stages t ON t.pipeline_id=s.pipeline_id AND t.name=m.new_name
 WHERE c.sales_stage_id=s.id AND p.name='Embudo de ventas';
 DELETE FROM public.pipeline_stages s USING public.pipelines p WHERE s.pipeline_id=p.id AND p.name='Embudo de ventas' AND s.name IN ('Interés por confirmar','Evaluando propuesta','Interés avanzado','Recontacto pendiente','No atiende llamada');
 UPDATE public.pipeline_stages s SET position=v.pos FROM (VALUES ('Nuevo',0),('No responde',1),('WhatsApp enviado, sin respuesta',2),('Contactado',3),('Interesado',4),('Próximo a Cierre',5),('Seguimiento futuro',6),('Venta cerrada',7),('No interesado',8)) v(name,pos) WHERE s.name=v.name AND s.pipeline_id IN (SELECT id FROM public.pipelines WHERE name='Embudo de ventas');
 UPDATE public.private_wa_chats SET stage=CASE stage WHEN 'Interés por confirmar' THEN 'Contactado' WHEN 'Evaluando propuesta' THEN 'Interesado' WHEN 'Interés avanzado' THEN 'Interesado' ELSE 'No responde' END WHERE stage IN ('Interés por confirmar','Evaluando propuesta','Interés avanzado','Recontacto pendiente','No atiende llamada');
END $$;
