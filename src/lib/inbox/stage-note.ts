import {toast} from "sonner";
export function stageNote(name?:string){
 if(!name||!["no interesado","seguimiento futuro","próximo a cierre"].includes(name.trim().toLowerCase()))return "";
 const note=window.prompt(name+" · Nota obligatoria\n"+(name.toLowerCase().startsWith("no")?"¿Por qué no le interesa?":name.toLowerCase().startsWith("próximo")?"¿Qué falta para cerrar la venta?":"¿Qué acordaron y cuándo vas a retomar el contacto?"));
 if(note===null)return null;
 if(!note.trim()||note.trim().length>2000){toast.error("Ingresá una nota de 1 a 2000 caracteres para cambiar la etapa.");return null;}
 return note.trim();
}

export function stageSaved(name?:string,message?:string){
 if(name?.trim().toLowerCase()==="entrevista pactada"){
  toast.success("Entrevista pactada guardada",{description:"Recordá agendar la fecha y la hora de la entrevista.",duration:2000,closeButton:true,dismissible:true});
 }else if(message)toast.success(message);
}
