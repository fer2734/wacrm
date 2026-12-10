"use client";
import {useEffect} from 'react';
import {useRouter} from 'next/navigation';
import {toast} from 'sonner';
import {createClient} from '@/lib/supabase/client';
import {useAuth} from '@/hooks/use-auth';
// Native system notifications are delivered exclusively by Web Push.
// The foreground listener only updates the agenda and its in-app toast.
export function AgendaAlarmListener(){const {user,accountId}=useAuth();const router=useRouter();
 useEffect(()=>{if(!user||!accountId)return;let cancelled=false,busy=false;
 const poll=async()=>{if(busy||cancelled||document.visibilityState!=='visible')return;busy=true;try{const db=createClient();const {data:{session}}=await db.auth.getSession();if(cancelled||session?.user.id!==user.id)return;const {data,error}=await db.rpc('claim_my_agenda_notifications');if(error||cancelled)return;
 for(const task of data??[]){if(task.agenda_phase!=='due')continue;toast.warning(task.title,{id:'agenda-'+task.id,description:task.body||'Tenés una actividad agendada',duration:8000,action:{label:'Abrir agenda',onClick:()=>router.push('/agenda')}});}
 if(data?.length)window.dispatchEvent(new Event('wacrm-agenda-changed'));
 }finally{busy=false}};
 void poll();const interval=window.setInterval(()=>void poll(),15000);window.addEventListener('focus',poll);
 return()=>{cancelled=true;window.clearInterval(interval);window.removeEventListener('focus',poll)};
 },[user,accountId,router]);return null;}
