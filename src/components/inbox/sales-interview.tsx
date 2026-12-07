"use client";

import {useEffect,useRef,useState} from "react";
import {ClipboardList,Save,RefreshCw} from "lucide-react";
import {toast} from "sonner";
import {createClient} from "@/lib/supabase/client";
import {useAuth} from "@/hooks/use-auth";
import {Button} from "@/components/ui/button";

type Field={key:string;label:string;aliases?:string[];bot?:string[];options?:string[];wide?:boolean;placeholder?:string};
const groups:{title:string;fields:Field[]}[]=[
 {title:"01 · Necesidad",fields:[
  {key:"localidad",label:"Localidad",bot:["localidad"],wide:true},
  {key:"vehiculo",label:"Vehículo solicitado",aliases:["Vehículo buscado"],bot:["vehiculo"],wide:true,placeholder:"Ej. EcoSport"},
  {key:"marca",label:"Marca",bot:["marca"]},{key:"modelo",label:"Modelo",bot:["modelo"]},
  {key:"anio",label:"Año",aliases:["Años aproximados"],bot:["anios","year"]},{key:"tipo",label:"Tipo de vehículo",aliases:["Vehículo"],bot:["tipo_vehiculo"]},
  {key:"cilindrada",label:"Cilindrada",bot:["cilindrada"]},{key:"condicion",label:"Preferencia",options:["0 km","Usado","Indistinto"]}
 ]},
 {title:"02 · Capacidad económica",fields:[
  {key:"situacion",label:"Situación",wide:true,options:["Tiene usado","Tiene ahorros","Usado y ahorros","Sin ahorros","No quiere informar"]},
  {key:"usado",label:"Usado para entregar",bot:["usado"],wide:true,placeholder:"Marca, modelo, año y versión"},
  {key:"valorUsado",label:"Valor estimado del usado",wide:true,placeholder:"$"},
  {key:"entrega",label:"Tiene capital",aliases:["Tiene entrega"],bot:["tiene_capital"]},
  {key:"capital",label:"Capital disponible",bot:["capital"],placeholder:"$"},
  {key:"disponibilidad",label:"Disponibilidad del dinero",wide:true,placeholder:"Disponible ahora, plazo fijo, fecha futura…"},
  {key:"cuota",label:"Cuota mensual",bot:["cuota"],wide:true,placeholder:"$ máximo que puede pagar"}
 ]},
 {title:"03 · Propuesta y cierre",fields:[
  {key:"operacion",label:"Operación",bot:["tipo_operacion","operacion"],wide:true},
  {key:"alternativa",label:"Alternativa comercial",options:["Llave por llave","Con entrega de capital","Financiación sin entrega"],wide:true},
  {key:"retiro",label:"Plazo de retiro",wide:true,placeholder:"Cuota / mes previsto"},
  {key:"objecion",label:"Objeciones",wide:true},
  {key:"compromiso",label:"Compromiso / próximo paso",wide:true},
  {key:"detalles",label:"Detalles adicionales",aliases:["Información complementaria"],bot:["additional_details"],wide:true}
 ]}
];
const fields=groups.flatMap(g=>g.fields);
const norm=(s:string)=>s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
const byLabel=new Map(fields.flatMap(f=>[f.label,...(f.aliases??[])].map(l=>[norm(l),f.key] as const)));
const clean=(v:unknown)=>typeof v==="string"||typeof v==="number"||typeof v==="boolean"?String(v).trim().replace(/^"|"$/g,""):"";
function parse(info:string|null,vars:Record<string,unknown>){
 const values:Record<string,string>={},extras:string[]=[];
 for(const f of fields){const v=(f.bot??[]).map(k=>clean(vars[k])).find(Boolean);if(v)values[f.key]=v;}
 // Keep every unrecognized line, including existing free-form information.
 const manualKeys=new Set<string>();
 for(const line of (info??"").split("\n")){
  const i=line.indexOf(":");const key=i>0?byLabel.get(norm(line.slice(0,i))):undefined;
  if(key){if(manualKeys.has(key)){extras.push(line);continue;}manualKeys.add(key);values[key]=line.slice(i+1).trim();}
  else if(line.trim())extras.push(line);
 }
 return {values,extras};
}
function serialize(values:Record<string,string>,extras:string[]){
 return [...fields.filter(f=>values[f.key]?.trim()).map(f=>f.label+": "+values[f.key].trim().replace(/[\r\n]+/g," ")),...extras].join("\n");
}
export function SalesInterview({contactId,conversationId}:{contactId:string;conversationId?:string}){
 const {canSendMessages}=useAuth();
 const [values,setValues]=useState<Record<string,string>>({});
 const [extras,setExtras]=useState<string[]>([]);
 const [baseline,setBaseline]=useState<string|null>(null);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[failed,setFailed]=useState(false),[botFailed,setBotFailed]=useState(false),[dirty,setDirty]=useState(false),[reload,setReload]=useState(0);
 const dirtyRef=useRef(false);
 const request=useRef(0);
 useEffect(()=>{
  let active=true;
  const load=async()=>{
   if(dirtyRef.current)return;
   const ticket=++request.current;
   try{
    const db=createClient();
    const [row,bot]=await Promise.all([db.from("contacts").select("sales_info").eq("id",contactId).maybeSingle(),conversationId?db.rpc("get_conversation_intake_summary",{p_conversation_id:conversationId}):Promise.resolve({data:null,error:null})]);
    if(!active||ticket!==request.current||dirtyRef.current)return;
    if(row.error||!row.data)throw Error("contact");
    const current=row.data.sales_info??null;
    const parsed=parse(current,bot.data&&typeof bot.data==="object"&&!Array.isArray(bot.data)?bot.data as Record<string,unknown>:{});
    setBaseline(current);setValues(parsed.values);setExtras(parsed.extras);setFailed(false);setBotFailed(!!bot.error);
   }catch{if(active&&ticket===request.current&&!dirtyRef.current)setFailed(true);}
   finally{if(active&&ticket===request.current)setLoading(false);}
  };
  void load();
  const sync=()=>{if(!dirtyRef.current&&document.visibilityState==="visible")void load();};
  window.addEventListener("wacrm:sales-info-changed",sync);
  window.addEventListener("focus",sync);
  return()=>{active=false;window.removeEventListener("wacrm:sales-info-changed",sync);window.removeEventListener("focus",sync);};
 },[contactId,conversationId,reload]);
 function change(key:string,value:string){dirtyRef.current=true;setDirty(true);setValues(prev=>({...prev,[key]:value}));}
 async function save(){
  if(!canSendMessages||saving||failed||loading||!dirty)return;
  setSaving(true);
  try{
   const db=createClient();
   const {data,error}=await db.from("contacts").select("sales_info").eq("id",contactId).maybeSingle();
   if(error||!data)throw Error("read");
   if((data.sales_info??null)!==baseline){toast.error("Otro usuario modificó la información. Conservá tus cambios y revisá antes de recargar.");return;}
   const next=serialize(values,extras);
   if(next.length>10000){toast.error("La información supera los 10.000 caracteres.");return;}
   const result=await db.rpc("sales_followup_edit",{p_contact:contactId,p_kind:"info",p_text:next,p_note:null});
   if(result.error)throw result.error;
   setBaseline(next);dirtyRef.current=false;setDirty(false);
   window.dispatchEvent(new Event("wacrm:sales-info-changed"));toast.success("Ficha comercial guardada");
  }catch{toast.error("No se pudo guardar. Tus cambios siguen en la ficha.");}
  finally{setSaving(false);}
 }
 const completed=fields.filter(f=>values[f.key]?.trim()).length;
 return <section className="mb-3 rounded-lg border border-border bg-background p-2.5" aria-label="Ficha comercial">
  <div className="mb-2 flex items-center justify-between gap-1"><h4 className="flex items-center gap-1 font-semibold"><ClipboardList className="size-4 text-primary"/>Ficha comercial</h4><span className="text-[10px] text-muted-foreground">{completed}/{fields.length} campos</span></div>
  {loading?<p className="text-xs text-muted-foreground">Cargando ficha…</p>:failed?<div role="alert" className="text-xs text-destructive">No se pudo cargar. <button type="button" className="underline" onClick={()=>{setLoading(true);setReload(v=>v+1);}}>Reintentar</button></div>:<>
   <p className="mb-2 text-[10px] text-muted-foreground">{botFailed?"No se pudo leer el bot. Se muestra la información guardada.":"Datos del bot completados cuando están disponibles. Solo uso interno."}</p>
   {groups.map(g=><div key={g.title} className="mb-2"><h5 className="mb-1 border-b border-border pb-1 text-[11px] font-semibold">{g.title}</h5><div className="grid grid-cols-2 gap-1.5">{g.fields.map(f=><label key={f.key} className={"min-w-0 text-[10px] text-muted-foreground "+(f.wide?"col-span-2":"")}><span className="mb-0.5 block">{f.label}</span>{f.options?<select value={values[f.key]??""} disabled={!canSendMessages||saving} onChange={e=>change(f.key,e.target.value)} className="h-8 w-full min-w-0 rounded border border-input bg-background px-1.5 text-xs text-foreground"><option value="">Sin completar</option>{values[f.key]&&!f.options.includes(values[f.key])&&<option value={values[f.key]}>{values[f.key]}</option>}{f.options.map(o=><option key={o}>{o}</option>)}</select>:<input value={values[f.key]??""} onChange={e=>change(f.key,e.target.value)} disabled={!canSendMessages||saving} maxLength={600} placeholder={f.placeholder??"Sin completar"} className="h-8 w-full min-w-0 rounded border border-input bg-background px-1.5 text-xs text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"/>}</label>)}</div></div>)}
   {!!extras.length&&<details className="mb-2 text-xs"><summary className="cursor-pointer text-muted-foreground">Información previa conservada</summary><p className="mt-1 whitespace-pre-wrap break-words">{extras.join("\n")}</p></details>}
   {canSendMessages&&<div className="sticky bottom-0 flex items-center gap-1 bg-background py-1"><Button size="sm" className="flex-1 text-xs" disabled={saving||!dirty} onClick={()=>void save()}><Save className="size-3.5"/>{saving?"Guardando…":dirty?"Guardar ficha":"Guardada"}</Button><Button size="icon-sm" variant="outline" title="Recargar ficha" aria-label="Recargar ficha" disabled={saving} onClick={()=>{if(dirty&&!window.confirm("¿Descartar cambios sin guardar?"))return;dirtyRef.current=false;setDirty(false);setLoading(true);setReload(v=>v+1);}}><RefreshCw className="size-3.5"/></Button></div>}
  </>}
 </section>;
}
