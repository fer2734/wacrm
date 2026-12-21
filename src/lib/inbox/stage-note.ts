import {toast} from "sonner";

export function stageNoteQuestion(name?:string){
 switch(name?.trim().toLocaleLowerCase("es-AR")){
  case "no interesado": return "¿Por qué no le interesa?";
  case "seguimiento futuro": return "¿Qué acordaron y cuándo vas a retomar el contacto?";
  case "próximo a cierre": return "¿Qué falta para cerrar la venta?";
  default: return null;
 }
}
export function validStageNote(value:string){return value.trim().length>0&&value.trim().length<=2000;}

export function stageSaved(name?:string,message?:string){
 if(name?.trim().toLowerCase()==="entrevista pactada"){
  toast.success("Entrevista pactada guardada",{description:"Recordá agendar la fecha y la hora de la entrevista.",duration:2000,closeButton:true,dismissible:true});
 }else if(message)toast.success(message);
}
