CREATE OR REPLACE FUNCTION valle_reporting.contact_activity_v2(p_conversations uuid[])
 RETURNS TABLE(conversation_id uuid, last_sent_at timestamp with time zone, source text, next_followup_at timestamp with time zone, last_message_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
WITH me AS MATERIALIZED (
 SELECT p.account_id,p.user_id,p.account_role FROM public.profiles p WHERE p.user_id=(SELECT auth.uid()) LIMIT 1
), scope AS MATERIALIZED (
 SELECT v.id,v.account_id,v.contact_id,v.assigned_agent_id,v.last_message_at,
 regexp_replace(regexp_replace(coalesce(c.phone,''),'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2') AS phone
 FROM me JOIN public.conversations v ON v.account_id=me.account_id JOIN public.contacts c ON c.id=v.contact_id AND c.account_id=v.account_id
 WHERE cardinality(p_conversations)<=500 AND v.id=ANY(p_conversations)
 AND (v.assigned_agent_id=me.user_id OR me.account_role IN ('owner','admin') OR
 (me.account_id='b16cd4cb-2330-444a-a97e-c4e11c2b104b'::uuid AND me.user_id IN ('4e19cc62-ab46-449c-9235-4279c7c0d7b9'::uuid,'b64db5cb-ee07-41f0-89ca-6bd9e381bfb8'::uuid) AND EXISTS(SELECT 1 FROM public.profiles a WHERE a.account_id=v.account_id AND a.user_id=v.assigned_agent_id AND a.account_role='agent')))
)
SELECT s.id,GREATEST(g.sent_at,w.sent_at),CASE WHEN w.sent_at IS NOT NULL AND (g.sent_at IS NULL OR w.sent_at>g.sent_at) THEN 'private' WHEN g.sent_at IS NOT NULL THEN 'general' END,t.starts_at,GREATEST(s.last_message_at,w.last_message_at)
FROM scope s
LEFT JOIN LATERAL (
 SELECT max(m.created_at) sent_at FROM public.messages m WHERE m.conversation_id=s.id AND m.sender_type='agent' AND m.sender_id=s.assigned_agent_id AND m.status IN ('sent','delivered','read')
) g ON true
LEFT JOIN LATERAL (
 SELECT max(m.sent_at) FILTER (WHERE m.from_me) sent_at, max(GREATEST(c.last_message_at,m.sent_at)) last_message_at FROM public.private_wa_chats c
 JOIN public.private_wa_inboxes i ON i.account_id=c.account_id AND i.user_id=c.user_id AND i.linked_number=c.linked_number
 LEFT JOIN public.private_wa_messages m ON m.account_id=c.account_id AND m.user_id=c.user_id AND m.linked_number=c.linked_number AND m.chat_id=c.chat_id AND m.kind NOT IN ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history')
 WHERE c.account_id=s.account_id AND c.user_id=s.assigned_agent_id AND length(s.phone) BETWEEN 8 AND 15
 AND regexp_replace(regexp_replace(coalesce(c.phone,''),'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2')=s.phone
 AND NOT EXISTS(SELECT 1 FROM public.contacts other WHERE other.account_id=s.account_id AND other.id<>s.contact_id AND regexp_replace(regexp_replace(coalesce(other.phone,''),'[^0-9]','','g'),'^(549|54)([0-9]{10})$','\2')=s.phone)
) w ON true
LEFT JOIN LATERAL (SELECT min(a.starts_at) starts_at FROM public.advisor_tasks a WHERE a.account_id=s.account_id AND a.user_id=s.assigned_agent_id AND a.contact_id=s.contact_id AND NOT a.completed) t ON true
$function$;
WITH affected AS (
 select c.account_id,c.user_id,c.linked_number,c.chat_id,c.last_message_at as old_at,c.last_message as old_body
 from public.private_wa_chats c
 where exists(select 1 from public.private_wa_messages m where (m.account_id,m.user_id,m.linked_number,m.chat_id)=(c.account_id,c.user_id,c.linked_number,c.chat_id) and m.sent_at=c.last_message_at and m.kind in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history') and c.last_message=coalesce(nullif(m.body,''),m.kind))
), corrected as (
 select a.*,m.sent_at,m.preview from affected a
 left join lateral (select m.sent_at,coalesce(nullif(m.body,''),m.kind) preview from public.private_wa_messages m where (m.account_id,m.user_id,m.linked_number,m.chat_id)=(a.account_id,a.user_id,a.linked_number,a.chat_id) and m.kind not in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history') order by m.sent_at desc,m.message_id desc limit 1) m on true
)
update public.private_wa_chats c set last_message=co.preview,last_message_at=co.sent_at from corrected co where (c.account_id,c.user_id,c.linked_number,c.chat_id)=(co.account_id,co.user_id,co.linked_number,co.chat_id) and c.last_message_at is not distinct from co.old_at and c.last_message is not distinct from co.old_body;