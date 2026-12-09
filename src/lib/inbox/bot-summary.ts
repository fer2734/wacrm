export type SummaryFields = Record<string, unknown>;
type Field = [string, string];
export type SummaryRow = {key:string; label:string; value:string; wide?:boolean};
export type SummaryGroup = {title:string; rows:SummaryRow[]};

const identity:Field[]=[["nombre","Nombre"],["localidad","Localidad"]];
const interest:Field[]=[["tipo_vehiculo","Tipo"],["vehiculo","Vehículo solicitado"],["marca","Marca"],["modelo","Modelo"],["anios","Año"],["year","Año"],["cilindrada","Cilindrada"]];
const owned:Field[]=[["tiene_usado","Tiene vehículo"],["vehiculo_actual","Vehículo actual"],["marca_usado","Marca"],["modelo_usado","Modelo"],["anio_usado","Año"],["usado","Usado para entregar"]];
const finance:Field[]=[["tiene_capital","Cuenta con dinero o usado"],["capital_efectivo","Capital en dinero"],["cuota","Cuota mensual"],["tipo_operacion","Operación"],["operacion","Operación"]];
const extras:Field[]=[["additional_details","Detalles"]];
function valueOf(vars:SummaryFields,key:string):string{
 const v=vars[key];
 if(v===null||v===undefined)return "";
 return (typeof v==="object"?JSON.stringify(v):String(v)).replace(/^"|"$/g,"").trim();
}
function rowsFor(vars:SummaryFields,fields:Field[]):SummaryRow[]{
 const result:SummaryRow[]=[];
 for(const [key,label] of fields){
  const value=valueOf(vars,key);
  if(!value||result.some(r=>r.label===label&&r.value===value))continue;
  result.push({key,label,value,wide:key==="usado"||key==="vehiculo_actual"||key==="additional_details"});
 }
 return result;
}
// The old questionnaire deliberately accepts either money or a trade-in in
// capital. Never assume a bare year, free text, or combined reply is cash.
function clearlyCash(value:string):boolean{
 return /^(?:\$?\s*\d[\d.,]*\s*(?:pesos|ars|mill[oó]n(?:es)?|mil|m)?|\s*(?:sin (?:dinero|capital)|nada|cero))$/i.test(value)
   && !/^\d{4}$/.test(value.trim());
}
export function botSummaryGroups(vars:SummaryFields|null|undefined,includeInitial=false):SummaryGroup[]{
 const data=vars??{};
 const actual=rowsFor(data,owned);
 const funding=rowsFor(data,finance);
 const legacy=valueOf(data,"capital");
 if(legacy){
  if(clearlyCash(legacy))funding.splice(Math.min(1,funding.length),0,{key:"capital",label:"Capital declarado",value:legacy});
  else actual.push({key:"capital",label:"Entrega declarada (dinero o usado)",value:legacy,wide:true});
 }
 const negative=/^(no|no tengo|ninguno|ninguna|sin usado|sin veh[ií]culo)$/i;
 const hasActual=actual.some(r=>r.key!=="capital"&&!negative.test(r.value));
 if(!hasActual&&!actual.length&&valueOf(data,"tiene_capital")){
  actual.push({key:"actual_not_reported",label:"Vehículo para entregar",value:/^no$/i.test(valueOf(data,"tiene_capital"))?"No declara entrega":"Sin dato específico",wide:true});
 }
 const detail=rowsFor(data,extras);
 if(includeInitial)detail.push(...rowsFor(data,[["initial_message","Consulta inicial"]]));
 return [
  {title:"Datos del cliente",rows:rowsFor(data,identity)},
  {title:"Vehículo de interés",rows:rowsFor(data,interest)},
  {title:"Vehículo actual / usado para entregar",rows:actual},
  {title:"Financiación",rows:funding},
  {title:"Información adicional",rows:detail},
 ].filter(g=>g.rows.length);
}
export function formatBotSummary(vars:SummaryFields|null|undefined):string{
 return botSummaryGroups(vars).map(g=>g.title+"\n"+g.rows.map(r=>r.label+": "+r.value).join("\n")).join("\n\n");
}
