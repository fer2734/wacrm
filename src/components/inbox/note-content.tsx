"use client";
import { AudioTranscription } from "@/components/inbox/audio-transcription";

import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
const names:Record<string,string>={initial_message:"Mensaje inicial",tipo_vehiculo:"Tipo de vehículo",vehiculo:"Vehículo",marca:"Marca",modelo:"Modelo",anios:"Año aproximado",year:"Año",cilindrada:"Cilindrada",tiene_capital:"Tiene capital",capital:"Capital disponible",cuota:"Cuota mensual",nombre:"Nombre",localidad:"Localidad",usado:"Usado",tipo_operacion:"Operación"};
export function formatNote(value:string):string {
 const clean=(s:string)=>{try{const v=JSON.parse(s);return typeof v==="string"?v:s;}catch{return s.replace(/^["']|["']$/g,"");}};
 const label=(s:string)=>names[s]??s.replace(/_/g," ").replace(/^./,x=>x.toUpperCase());
 const render=(obj:Record<string,unknown>)=>Object.entries(obj).filter(([,v])=>v!==null&&v!=="").map(([k,v])=>label(k)+": "+(typeof v==="object"?JSON.stringify(v):String(v))).join("\n");
 let raw=value;try{const v=JSON.parse(raw);if(typeof v==="string")raw=v;else if(v&&typeof v==="object"&&!Array.isArray(v))return render(v);}catch{}
 return raw.split("\n").map(line=>{const m=/^([a-z_]+):\s*(.*)$/i.exec(line);return m?label(m[1])+": "+clean(m[2]):line;}).join("\n");
}
export function NoteContent({value,textSize="text-xs"}:{value:string;textSize?:"text-xs"|"text-sm"}){
 const path=value.startsWith("audio-note:")?value.slice(11).trim():null;
 const [url,setUrl]=useState("");const [failed,setFailed]=useState(false);
 useEffect(()=>{if(!path)return;let active=true;let objectUrl="";void createClient().storage.from("private-note-audio").download(path).then(({data,error})=>{if(!active)return;if(error||!data){setFailed(true);return;}objectUrl=URL.createObjectURL(data);setUrl(objectUrl);}).catch(()=>{if(active)setFailed(true)});return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};},[path]);
 if(path)return <div className={`min-w-0 ${textSize}`}><p className="font-medium">Nota de voz interna</p>{url?<div><audio controls preload="metadata" src={url} className="max-w-full w-52"/><AudioTranscription key={path} sourceKey={"note:"+path} src={url}/></div>:<p>{failed?"No se pudo cargar el audio":"Cargando audio…"}</p>}</div>;
 return <p className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${textSize} leading-relaxed text-foreground`}>{formatNote(value)}</p>;
}
