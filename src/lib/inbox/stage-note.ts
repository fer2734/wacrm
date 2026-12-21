import {toast} from "sonner";
export function stageNote(name?:string){
 if(!name||!["no interesado","seguimiento futuro"].includes(name.trim().toLowerCase()))return "";
 const note=window.prompt(name+" · Nota obligatoria\n"+(name.toLowerCase().startsWith("no")?"¿Por qué no le interesa?":"¿Qué acordaron y cuándo vas a retomar el contacto?"));
 if(note===null)return null;
 if(!note.trim()||note.trim().length>2000){toast.error("Ingresá una nota de 1 a 2000 caracteres para cambiar la etapa.");return null;}
 return note.trim();
}
