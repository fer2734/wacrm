"use client";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {createClient} from '@/lib/supabase/client';
import {useAuth} from '@/hooks/use-auth';
const Context=createContext<{aliases:Record<string,string>;save:(id:string,name:string)=>Promise<boolean>}>({aliases:{},save:async()=>false});
export function ContactAliasesProvider({children}:{children:ReactNode}){
 const {user,accountId,accountRole}=useAuth();const userId=user?.id;
 const identity=JSON.stringify([accountId,userId,accountRole]);
 const [state,setState]=useState<{identity:string;aliases:Record<string,string>}>({identity:"",aliases:{}});
 const revision=useRef(0);
 const aliases=state.identity===identity?state.aliases:{};
 useEffect(()=>{
  if(!userId||!accountId||!accountRole)return;
  let cancelled=false;
  const refresh=async()=>{
   const request=++revision.current;
   const {data,error}=await createClient().rpc('crm_visible_contact_aliases',{p_account:accountId});
   if(cancelled||request!==revision.current||error)return;
   const next=Object.fromEntries(((data??[]) as {contact_id:string;alias:string}[]).map(r=>[r.contact_id,r.alias]));
   setState(prev=>prev.identity===identity&&JSON.stringify(prev.aliases)===JSON.stringify(next)?prev:{identity,aliases:next});
  };
  void refresh();
  const onFocus=()=>{if(document.visibilityState==="visible")void refresh()};
  window.addEventListener("focus",onFocus);
  document.addEventListener("visibilitychange",onFocus);
  return()=>{cancelled=true;window.removeEventListener("focus",onFocus);document.removeEventListener("visibilitychange",onFocus)};
 },[userId,accountId,accountRole,identity]);
 const save=useCallback(async(id:string,name:string)=>{
  if(!userId||!accountId)return false;
  const alias=name.trim().slice(0,180);
  const {error}=await createClient().from('contact_aliases').upsert({user_id:userId,account_id:accountId,contact_id:id,alias},{onConflict:'user_id,contact_id'});
  if(error)return false;
  ++revision.current;
  setState(prev=>({identity,aliases:{...(prev.identity===identity?prev.aliases:{}),[id]:alias}}));
  return true;
 },[userId,accountId,identity]);
 return <Context.Provider value={{aliases,save}}>{children}</Context.Provider>;
}
export function useContactAliases(){return useContext(Context)}
