"use client";
import {useEffect} from 'react';
import {createClient} from '@/lib/supabase/client';
import {useAuth} from '@/hooks/use-auth';
// Native system notifications are delivered exclusively by Web Push.
// The foreground listener only updates the agenda without displaying a popup.
export function AgendaAlarmListener(){const {user,accountId}=useAuth();
 useEffect(()=>{if(!user||!accountId)return;let cancelled=false,busy=false;
 const poll=async()=>{if(busy||cancelled||document.visibilityState!=='visible')return;busy=true;try{const db=createClient();const {data:{session}}=await db.auth.getSession();if(cancelled||session?.user.id!==user.id)return;const {data,error}=await db.rpc('claim_my_agenda_notifications');if(error||cancelled)return;
 if(data?.length)window.dispatchEvent(new Event('wacrm-agenda-changed'));
 }finally{busy=false}};
 void poll();const interval=window.setInterval(()=>void poll(),60000);window.addEventListener('focus',poll);
 return()=>{cancelled=true;window.clearInterval(interval);window.removeEventListener('focus',poll)};
 },[user?.id,accountId]);return null;}
