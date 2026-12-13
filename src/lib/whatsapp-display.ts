const zone="America/Argentina/Salta";
const localDay=(d:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).filter(p=>p.type!=="literal").reduce((a,p)=>({...a,[p.type]:p.value}),{} as Record<string,string>);
export function chatDay(d:string){const v=new Date(d);if(!Number.isFinite(v.getTime()))return "";const p=localDay(v);return p.year+"-"+p.month+"-"+p.day;}
export function chatTime(d:string|null|undefined){if(!d||!Number.isFinite(Date.parse(d)))return "";return new Intl.DateTimeFormat("es-AR",{timeZone:zone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(d));}
function ageDays(d:string,now:Date){return Math.round((Date.parse(chatDay(now.toISOString()))-Date.parse(chatDay(d)))/86400000);}
export function chatListDate(d:string|null|undefined,now=new Date()){if(!d||!Number.isFinite(Date.parse(d)))return "";const n=ageDays(d,now);if(n===0)return chatTime(d);if(n===1)return "Ayer";if(n>1&&n<7)return new Intl.DateTimeFormat("es-AR",{timeZone:zone,weekday:"long"}).format(new Date(d));return new Intl.DateTimeFormat("es-AR",{timeZone:zone,day:"2-digit",month:"2-digit",year:"2-digit"}).format(new Date(d));}
export function chatDateSeparator(d:string,now=new Date()){if(!Number.isFinite(Date.parse(d)))return "";const n=ageDays(d,now);if(n===0)return "Hoy";if(n===1)return "Ayer";if(n>1&&n<7)return new Intl.DateTimeFormat("es-AR",{timeZone:zone,weekday:"long"}).format(new Date(d));return new Intl.DateTimeFormat("es-AR",{timeZone:zone,day:"numeric",month:"long",year:"numeric"}).format(new Date(d));}
export function fullChatDate(d:string|null|undefined){return d&&Number.isFinite(Date.parse(d))?new Intl.DateTimeFormat("es-AR",{timeZone:zone,dateStyle:"short",timeStyle:"short",hourCycle:"h23"}).format(new Date(d)):"";}
const colors:Record<string,string>={"nuevo":"blue","en gestion de unidades":"cyan","llamar mas tarde / agendado":"blue","interesado":"green","proximo a cierre":"violet","no responde llamada - envie whatsapp":"gray","no responde mensajes y corta llamada":"gray","seguimiento futuro":"violet","no interesado":"red","venta cerrada":"green","venta":"green","sin estado":"gray"};
export function stageTone(s:string){return colors[s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim()]||"gray";}
export function messagePreview(s:string|null){const map:Record<string,string>={ptt:"🎙 Audio",audio:"🎙 Audio",image:"📷 Foto",video:"Vídeo",document:"Documento",sticker:"Sticker",location:"Ubicación",vcard:"Contacto"};return s?map[s]||s:"";}

// Whole elapsed 24-hour days, not calendar boundaries.
export function elapsedDays(d:string|null|undefined,now=Date.now()){if(!d||!Number.isFinite(Date.parse(d)))return "";const days=Math.max(0,Math.floor((now-Date.parse(d))/86400000));return days===1?"1 día":days+" días";}
export function dateWithDays(d:string|null|undefined,now=Date.now()){return d&&Number.isFinite(Date.parse(d))?fullChatDate(d)+" · "+elapsedDays(d,now):"—";}
