import { NextResponse } from "next/server";
import { ForbiddenError, getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { canManageSalesDistribution } from "@/lib/auth/sales-distribution";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { safeReferralUrl } from "@/lib/whatsapp/ad-referral";

export const dynamic = "force-dynamic";
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isUuid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

async function authorize(){
  const ctx = await getCurrentAccount();
  if(!canManageSalesDistribution(ctx.role,ctx.accountId,ctx.userId)) throw new ForbiddenError("No tenés permiso para administrar la distribución.");
  return ctx;
}
const invalid = (message = "Configuración inválida.") => NextResponse.json({error:message},{status:400});

function dbFailure(error: {code?:string;message?:string}){
  console.error("[sales-routing]",error.code,error.message);
  const status = error.code==="42501" ? 403 : error.code==="22023"||error.code==="23505"||error.code==="23514" ? 400 : 500;
  return NextResponse.json({error:error.code==="23505"?"Ya existe una regla para esta publicación.":status===403?"No autorizado.":status===400?"Revisá la configuración.":"No se pudo guardar la distribución."},{status});
}

export async function GET(){
  try {
    const ctx=await authorize();
    const db=supabaseAdmin();
    const [account,profiles,rules,origins]=await Promise.all([
      db.from("accounts").select("sales_paused_assignees").eq("id",ctx.accountId).single(),
      db.from("profiles").select("user_id,full_name,email").eq("account_id",ctx.accountId).eq("account_role","agent").order("full_name"),
      db.from("sales_publication_routes").select("id,label,source_type,source_id,source_url,enabled_assignees").eq("account_id",ctx.accountId).order("created_at",{ascending:false}),
      db.rpc("list_sales_publication_origins",{p_account_id:ctx.accountId,p_actor_id:ctx.userId}),
    ]);
    const error=account.error||profiles.error||rules.error||origins.error;
    if(error)return dbFailure(error);
    const paused=new Set<string>(account.data.sales_paused_assignees??[]);
    return NextResponse.json({
      advisors:(profiles.data??[]).map(p=>({id:p.user_id,name:(p.full_name||p.email||"Asesor").trim(),enabled:!paused.has(p.user_id)})),
      rules:rules.data??[],
      detected:origins.data??[],
    },{headers:{"Cache-Control":"no-store"}});
  } catch(error){return toErrorResponse(error);}
}

export async function POST(request:Request){
  try{
    const ctx=await authorize();
    const body=await request.json().catch(()=>null);
    if(!body||typeof body!=="object")return invalid();
    const db=supabaseAdmin();
    const scope={p_account_id:ctx.accountId,p_actor_id:ctx.userId};
    if(body.action==="publication-create"){
      if(!Array.isArray(body.assignees)||body.assignees.length<1||body.assignees.length>100||!body.assignees.every(isUuid))return invalid("Elegí al menos un asesor.");
      const label=typeof body.label==="string"?body.label.trim().slice(0,250):"";
      let sourceType:string|null=null,sourceId:string|null=null,sourceUrl:string|null=null;
      let detectedLabel="";
      if(typeof body.detectionKey==="string"&&body.detectionKey){
        const {data,error}=await db.rpc("list_sales_publication_origins",scope);
        if(error)return dbFailure(error);
        const match=(data??[]).find((d:{ref_key:string})=>d.ref_key===body.detectionKey);
        if(!match)return invalid("La publicación ya no está en la lista. Actualizá la página.");
        sourceType=match.source_type;
        sourceId=match.source_id;
        sourceUrl=safeReferralUrl(match.source_url)??null;
        detectedLabel=match.label??"";
      }else{
        sourceUrl=safeReferralUrl(body.url)??null;
        if(!sourceUrl)return invalid("Pegá un enlace HTTPS válido de Facebook o Instagram.");
      }
      if(!sourceId&&!sourceUrl)return invalid("No hay una referencia verificable para esta publicación.");
      const {data,error}=await db.rpc("create_sales_publication_route",{
        ...scope,p_label:label||detectedLabel||"Publicación registrada",p_source_type:sourceType,
        p_source_id:sourceId,p_source_url:sourceUrl,p_assignees:body.assignees,
      });
      if(error)return dbFailure(error);
      return NextResponse.json({id:data});
    }
    if(body.action==="publication-toggle"){
      if(!isUuid(body.ruleId)||!isUuid(body.userId)||typeof body.enabled!=="boolean")return invalid();
      const {data,error}=await db.rpc("set_sales_publication_receiving",{...scope,p_route_id:body.ruleId,p_target_id:body.userId,p_enabled:body.enabled});
      if(error)return dbFailure(error);
      return NextResponse.json({enabledAssignees:data});
    }
    if(body.action==="publication-remove"){
      if(!isUuid(body.ruleId))return invalid();
      const {data,error}=await db.rpc("remove_sales_publication_route",{...scope,p_route_id:body.ruleId});
      if(error)return dbFailure(error);
      return NextResponse.json({removed:data});
    }
    if(body.action!==undefined&&body.action!=="general")return invalid();
    if(!isUuid(body.userId)||typeof body.enabled!=="boolean")return invalid();
    const {data,error}=await db.rpc("set_sales_agent_receiving",{...scope,p_target_id:body.userId,p_enabled:body.enabled});
    if(error)return dbFailure(error);
    return NextResponse.json({paused:data});
  }catch(error){return toErrorResponse(error);}
}
