export type ReplyCheck = {kind:"accept";value:string}|{kind:"clarify";message?:string};
export const normalizeSalesReply=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[¡!¿?.,;:]+/g," ").replace(/\s+/g," ").trim();
export function salesAside(raw:string):{kind:"greeting"|"location"|"question";message?:string}|null{
 const s=normalizeSalesReply(raw);
 if(/^(?:hola|buen dia|buenos dias|buenas tardes|buenas noches|buenas)(?: (?:hola|buenas|quiero (?:mas )?informacion(?: sobre (?:esto|el auto|la camioneta|la moto))?|me gustaria (?:conseguir|recibir|tener) mas informacion(?: sobre esto)?))?$/.test(s)||/^(?:quiero (?:mas )?informacion|mas informacion|me gustaria (?:conseguir|recibir|tener) mas informacion)(?: sobre esto)?$/.test(s))return {kind:"greeting"};
 if(/^(?:(?:hola|buenas) )?(?:de donde son|donde estan|donde quedan|donde se encuentran|de que localidad son|en que ciudad estan|en donde estan|ubicacion|direccion)(?: ustedes)?$/.test(s))return {kind:"location",message:"Estamos en General Roca, Río Negro. Atendemos consultas de toda la región."};
 if(/^(?:como (?:es|funciona|seria)|cuanto (?:sale|cuesta|tarda)|que (?:precio|requisitos|documentacion)|cuales son (?:los|las)|tienen (?:local|stock)|hacen envios|se puede|puedo (?:financiar|entregar|retirar)|donde |cuando )/.test(s))return {kind:"question",message:"Un asesor puede brindarte ese detalle. Para orientarte mejor, continuemos con estos datos."};
 return null;
}
export function salesVehicleChoice(raw:string):string|null{
 const s=normalizeSalesReply(raw);
 const m=/^(?:(?:mejor|prefiero|quiero|busco|en realidad|me interesa)(?: una?| el| la)? )?(moto|auto|camioneta)$/.exec(s);
 return m?.[1]??null;
}
export function validateSalesAnswer(key:string,raw:string):ReplyCheck{
 const value=raw.trim(), s=normalizeSalesReply(value);
 if(!value)return {kind:"clarify"};
 const aside=salesAside(value);if(aside)return {kind:"clarify",message:aside.message};
 if(/^(?:no lo se|no se|todavia no se|no tengo decidido|cualquiera|indistinto|a definir|otra|otro|no importa)$/.test(s))return {kind:"accept",value};
 if(key==="capital"&&/\b(?:usado|vehiculo|entrego|entregaria|permuta|tengo un|tengo una)\b/i.test(s))return {kind:"accept",value};
 if(key==="capital"||key==="cuota"){
   const short=/^\$?\s*(\d{1,3})\s*$/.exec(value);
   // In the local sales context, a positive bare 1–3 digit amount means thousands of pesos.
   if(short&&Number(short[1])>0)return {kind:"accept",value:String(Number(short[1])*1000)};
   if(!/\d/.test(value)&&!/(?:mill[oó]n|millones|mil|medio|cero|nada|sin capital|sin entrega)/i.test(value))return {kind:"clarify",message:"Indicá un importe aproximado en pesos, por favor."};
 }
 if(key==="anios"&&!/\d/.test(value)&&!/\b(?:nuevo|usado|reciente|antiguo|modelo|kilometro|km)\b/.test(s))return {kind:"clarify",message:"Indicá un año aproximado, un rango de años o si buscás un 0 km."};
 if(key==="cilindrada"&&!/\d/.test(value))return {kind:"clarify",message:"Indicá la cilindrada aproximada en cc."};
 if((key==="nombre"||key==="localidad")&&(!/\p{L}/u.test(value)||value.length>100))return {kind:"clarify"};
 return {kind:"accept",value};
}

/** Transport labels are display-only, even if a legacy caller marks one as text. */
export function isTechnicalMessageText(value:string):boolean {
 return /^\s*\[(?:Unsupported message type:[^\]]*|Interactive reply|Mensaje no compatible de WhatsApp|Respuesta interactiva sin contenido)\]\s*$/i.test(value);
}

/** Do not turn images, greetings, questions or numeric localities into names. */
export function isValidCommercialIdentityAnswer(key:string, raw:string):boolean {
 const value=raw.trim(), normalized=normalizeSalesReply(value);
 if(!value||value.length>100||isTechnicalMessageText(value)||salesAside(value)||/[¿?]/.test(value))return false;
 if(/^(?:ok(?:ay)?|dale|si|no|gracias|muchas gracias|bien|perfecto|no lo se|no se|a definir|no quiero decirlo)$/.test(normalized))return false;
 if(!/\p{L}/u.test(value))return false;
 if(key==="nombre")return /^[\p{L}\p{M}][\p{L}\p{M}\s.'’-]*$/u.test(value)&&!/^(?:soy de|vivo en|de la localidad|de la ciudad)\b/i.test(normalized)&&!/^(?:la pampa|rio negro|neuquen|general roca|san martin de los andes|buenos aires|cipolletti|villa regina|cutral co|plaza huincul|cinco saltos|centenario|anelo)$/.test(normalized);
 return true;
}
