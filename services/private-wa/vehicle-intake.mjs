// Narrow, deterministic recognition for the Valle free-text vehicle question.
// Preserve the customer's words; never guess a model or ask more than once.
const greeting = '¡Hola! 👋 Gracias por comunicarte con *Valle Automotores*.\n\nTe ayudamos a financiar tu próximo vehículo.';
const detail = '¡Perfecto! ¿Tenés algún modelo en mente o estás abierto a diferentes opciones?';
const priceIntro = 'Para orientarte con el precio,';
const normalize = (/** @type {string} */ text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const kind = /\b(?:autos?|automoviles?|coches?|camionetas?|motos?|motocicletas?|suv|pickup|pick up)\b/;
const model = /\b(?:hilux|corolla|etios|yaris|cronos|argo|toro|strada|gol(?: trend)?|polo|vento|golf|amarok|saveiro|nivus|t cross|focus|fiesta|ranger|ecosport|onix|prisma|cruze|tracker|s10|s 10|duster|sandero|logan|kangoo|oroch|compass|renegade|peugeot (?:208|207|308|2008)|tornado|rouser|wave|xr 150|xr 300|cb 190|glh 150|trk 502|mt 03|fz 25)\b/;
const price = /\b(?:precio|precios|cuanto (?:sale|cuesta|vale)|valor|cotizacion)\b/;
const undecided = /\b(?:no (?:lo )?se|no tengo (?:preferencia|modelo)|a definir|cualquiera|me da igual|abiert[oa] a|sin preferencia|indistinto)\b/;
const trade = /\b(?:tengo|entrego|entregar|permuto|parte de pago|mi|mis|vendo|no quiero|no busco|no me interesa)\b/;
const genericWords = new Set('hola buenas buen dia noches tardes gracias si quiero quisiera querria me interesa interesaria gustaria gusta estoy estamos buscando buscar busco comprar compra adquirir financiar financiación financiacion sacar tener necesito necesitamos necesitamos un una unos unas el la los las de del para por con en auto autos automovil automoviles coche coches camioneta camionetas moto motos motocicleta motocicletas suv pickup pick up 0 0km km cero kilometro nuevo nueva usado usada usados usadas chico chica grande familiar economico economica barato barata automatico automatica manual simple normal nomas solo solamente porfavor favor algo algun alguna mas o y que cual cuanto sale cuesta vale precio valor'.split(' '));
/** @param {string} raw */
export function isGenericInterest(raw){
 const s=normalize(raw);
 return kind.test(s)&&!undecided.test(s)&&!model.test(s)&&s.split(' ').every(word=>genericWords.has(word));
}
/** @param {string} raw @returns {Record<string,unknown>} */
export function initialVehicleVars(raw){
 const text=raw.trim().slice(0,1000),s=normalize(text);
 if(!text)return {};
 if(model.test(s)&&!trade.test(s)&&!undecided.test(s))return {vehiculo:text,_intake_opening:price.test(s)?'specific_price':'specific'};
 if(isGenericInterest(text)&&!trade.test(s))return {vehiculo:text,_intake_opening:price.test(s)?'generic_price':'generic'};
 return price.test(s)?{_intake_opening:'price'}:{};
}
/** @param {Record<string,unknown>} vars */
export function alreadySpecified(vars){return vars._intake_opening==='specific'||vars._intake_opening==='specific_price';}
/** @param {string} base @param {Record<string,unknown>} vars */
export function vehiclePrompt(base,vars){
 if(vars._intake_opening==='generic')return greeting+'\n\n'+detail;
 if(vars._intake_opening==='generic_price')return greeting+'\n\nPara orientarte con el precio, ¿tenés algún modelo en mente o estás abierto a diferentes opciones?';
 if(vars.vehiculo)return detail;
 if(vars._intake_opening==='price')return base.replace('¿Qué estás buscando:',priceIntro+' ¿qué estás buscando:');
 return base;
}
/** @param {string} base @param {Record<string,unknown>} vars */
export function capitalPrompt(base,vars){
 if(!alreadySpecified(vars))return base;
 return greeting+'\n\n'+(vars._intake_opening==='specific_price'?'Vamos a orientarte con el precio. ':'¡Perfecto! ')+base;
}
/** @param {Record<string,unknown>} vars @param {string} raw */
export function takeVehicleReply(vars,raw){
 const previous=typeof vars.vehiculo==='string'?vars.vehiculo.trim():'';
 const text=raw.trim();
 const result={...vars,vehiculo:previous?previous+' — '+text:text};
 delete result._intake_opening;
 return {vars:result,refine:!previous&&isGenericInterest(text)};
}
/** @param {Record<string,unknown>} vars @returns {Record<string,unknown>} */
export function clearOpening(vars){const result={...vars};delete result._intake_opening;return result;}
