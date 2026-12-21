"use client";

import { createClient } from "@/lib/supabase/client";
import { fetchCountedPages } from "@/lib/supabase/paged-query";
import type { PipelineStage } from "@/types";

// A small, identity-scoped catalog cache: labels rarely change but many
// mounted controls request the same list. Never cache contact data here.
const TTL = 120_000;
type Entry={key:string;expires:number;value?:PipelineStage[];pending?:Promise<PipelineStage[]>};
let entry:Entry|undefined;
export async function loadStageCatalog(accountId:string,userId:string):Promise<PipelineStage[]>{
 const key=accountId+":"+userId;
 if(entry?.key===key){
  if(entry.pending)return entry.pending;
  if(entry.value&&entry.expires>Date.now())return entry.value;
 }
 const next:Entry={key,expires:0};
 entry=next;
 const db=createClient();
 next.pending=fetchCountedPages<PipelineStage>((from,to,count)=>db.from("pipeline_stages")
   .select("*",count?{count:"exact"}:undefined).order("position").order("id").range(from,to))
  .then(rows=>{next.value=rows;next.expires=Date.now()+TTL;return rows;})
  .finally(()=>{next.pending=undefined;});
 return next.pending;
}
