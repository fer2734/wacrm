create table public.private_wa_shared_history (
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references public.accounts(id) on delete cascade,
 conversation_id uuid not null references public.conversations(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 source_user_id uuid not null,
 source_inbox_id uuid not null,
 source_phone text not null,
 source_chat_id text not null,
 source_message_id text not null,
 source_name text not null,
 body text not null,
 kind text not null,
 from_me boolean not null,
 has_media boolean not null,
 sent_at timestamptz not null,
 shared_at timestamptz not null default now(),
 transcription text,
 unique(conversation_id,recipient_id,source_inbox_id,source_phone,source_chat_id,source_message_id)
);
alter table public.private_wa_shared_history enable row level security;
revoke all on public.private_wa_shared_history from public,anon,authenticated;
grant select on public.private_wa_shared_history to authenticated;
create index private_wa_shared_history_lookup on public.private_wa_shared_history(conversation_id,recipient_id,sent_at,id);
create policy private_wa_shared_history_recipient on public.private_wa_shared_history for select to authenticated using (
 recipient_id=(select auth.uid()) and public.is_account_member(account_id) and exists (
 select 1 from public.conversations c where c.id=conversation_id and c.account_id=private_wa_shared_history.account_id and c.assigned_agent_id=(select auth.uid())
 ));
create function public.transfer_private_wa_contact_with_history(p_inbox uuid,p_chat text,p_target_user_id uuid,p_share_history boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); aid uuid; linked text; source_label text; conv uuid;
begin
 if actor is null or p_share_history is null then raise exception 'Elegí si querés compartir el historial' using errcode='42501'; end if;
 -- Existing RPC checks ownership, role, target, contact identity and locks the source chat.
 conv:=public.transfer_private_wa_contact(p_inbox,p_chat,p_target_user_id);
 if not p_share_history then return conv; end if;
 select i.account_id,i.linked_number,coalesce(nullif(trim(p.full_name),''),'Asesor') into aid,linked,source_label
 from public.private_wa_inboxes i join public.profiles p on p.user_id=i.user_id and p.account_id=i.account_id
 where i.id=p_inbox and i.user_id=actor;
 if aid is null or linked is null or not exists(select 1 from public.conversations c where c.id=conv and c.account_id=aid and c.assigned_agent_id=p_target_user_id) then
 raise exception 'No se pudo validar la derivación' using errcode='42501'; end if;
 insert into public.private_wa_shared_history(account_id,conversation_id,recipient_id,source_user_id,source_inbox_id,source_phone,source_chat_id,source_message_id,source_name,body,kind,from_me,has_media,sent_at,transcription)
 select aid,conv,p_target_user_id,actor,p_inbox,linked,p_chat,m.message_id,source_label,coalesce(m.body,''),m.kind,m.from_me,m.has_media,m.sent_at,t.transcription
 from public.private_wa_messages m
 left join lateral (
 select coalesce(a.corrected_text,a.original_text) as transcription from public.audio_transcriptions a
 where m.kind in ('ptt','audio') and a.account_id=aid and a.user_id=actor and a.source_key in (
 encode(sha256(convert_to(array_to_json(array['private',p_inbox::text,linked,p_chat,m.message_id])::text,'UTF8')),'hex'),
 encode(sha256(convert_to('small-es-valle-v3'||chr(10)||array_to_json(array['private',p_inbox::text,linked,p_chat,m.message_id])::text,'UTF8')),'hex'))
 order by (a.model_version='small-es-valle-v3') desc,a.updated_at desc limit 1
 ) t on true
 where m.account_id=aid and m.user_id=actor and m.linked_number=linked and m.chat_id=p_chat
 and m.kind not in ('e2e_notification','notification_template','notification','gp2','protocol','revoked','ciphertext','call_log','unknown','pinned_message','message_history_notice','biz_content_placeholder','group-history')
 and m.sent_at<=now()
 on conflict(conversation_id,recipient_id,source_inbox_id,source_phone,source_chat_id,source_message_id) do nothing;
 return conv;
end $$;
revoke all on function public.transfer_private_wa_contact_with_history(uuid,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.transfer_private_wa_contact_with_history(uuid,text,uuid,boolean) to authenticated;
