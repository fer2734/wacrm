"use client";
import {useCallback} from "react";
import {useAuth} from "@/hooks/use-auth";
import {createClient} from "@/lib/supabase/client";
import {useSharedResource} from "./use-shared-resource";
import type {ContactNote} from "@/types";
const EMPTY:ContactNote[]=[];
export function useContactNotes(contactId:string){
 const {accountId,user,accountRole}=useAuth();
 const key=accountId&&user?.id&&accountRole&&contactId?JSON.stringify(["notes",accountId,user.id,accountRole,contactId]):"";
 const load=useCallback(async(signal:AbortSignal)=>{
  const {data,error}=await createClient().from("contact_notes").select("id,contact_id,user_id,account_id,note_text,created_at").eq("account_id",accountId!).eq("contact_id",contactId).order("created_at",{ascending:false}).abortSignal(signal);
  if(error)throw error;return (data??[]) as ContactNote[];
 },[accountId,contactId]);
 const result=useSharedResource({key,load,events:["wacrm:contact-notes-changed"],tables:["contact_notes"],interval:120000,retain:true});
 return {notes:result.data??EMPTY,loading:result.loading};
}
