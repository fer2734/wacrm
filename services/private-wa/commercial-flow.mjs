// Private transport adapter: consumes the active commercial graph, never runs its handoff.
import {initialVehicleVars,alreadySpecified,vehiclePrompt,capitalPrompt,takeVehicleReply,clearOpening} from './vehicle-intake.mjs';
export const normalize = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[¡!¿?.,;:]+/g,' ').replace(/\s+/g,' ').trim();
// Short greetings and generic enquiries are valid only after the runner's first-contact checks.
export function isCommercialOpening(raw){
 const s=normalize(raw).replace(/^[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D\s]+|[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D\s]+$/gu,'').trim();
 if(/^(?:hol+a+|buenas(?: tardes| noches)?|buen(?:os)? dias?|buen dia|saludos|que tal)(?: (?:buenas(?: tardes| noches)?|buen(?:os)? dias?|buen dia))?$/.test(s))return true;
 if(/\b(?:info(?:rmacion)?|informes|consultas?|consultar|detalles|asesoramiento|presupuesto|precios?|cotizaciones?)\b/.test(s))return true;
 if(/\b(?:como (?:es|funciona|seria)|(?:me )?(?:explicas|explican|contas|cuentan) como|(?:cuanto|cuantos) (?:sale|cuesta|tarda)|(?:cuales|que) (?:son los|son las)?\s*(?:requisitos|condiciones)|me interesa)\b/.test(s))return true;
 return /\b(?:motos?|autos?|automoviles?|camionetas?|vehiculos?|financi(?:acion|ar|ado)|cuotas?|entrega pactada|0\s*km|hilux|corolla|etios|yaris|cronos|amarok|ranger|duster|tornado|benelli|triax|valle automotores)\b/.test(s);
}
const allowed = new Set(['start','send_buttons','send_list','collect_input','send_message','handoff','end']);
export function supportedFlow(flow) {
 if (!flow || !Array.isArray(flow.nodes) || !flow.nodes.length || flow.nodes.length > 100) return false;
 const keys = new Set(flow.nodes.map(n => n.node_key));
 if (!keys.has(flow.entry_node_id) || keys.size !== flow.nodes.length) return false;
 return flow.nodes.every(n => allowed.has(n.node_type) && n.config && typeof n.config === 'object' &&
  [n.config.next_node_key,...options(n).map(o=>o.next_node_key)].filter(Boolean).every(k=>keys.has(k)));
}
const options=n=>n?.node_type==='send_buttons'?(n.config.buttons||[]):n?.node_type==='send_list'?(n.config.sections||[]).flatMap(s=>s.rows||[]):[];
const render=(text,vars)=>String(text||'').replace(/\{\{\s*vars\.([\w]+)\s*\}\}/g,(_,key)=>String(vars[key]??''));
const getNode=(s,key)=>s.flow.nodes.find(n=>n.node_key===key);
export function promptFor(s) {
 const n=getNode(s,s.node); if(!n)return '';
 const base=render(n.config.prompt_text||n.config.text,s.vars);
 const text=n.node_key==='vehicle_interest'?vehiclePrompt(base,s.vars):n.node_key==='capital'?capitalPrompt(base,s.vars):base;
 const menu=options(n);
 return menu.length?text+'\n\n'+menu.map((o,i)=>(i+1)+'. '+render(o.title,s.vars)).join('\n')+'\nRespondé con el número o la opción.':text;
}
export function enter(s,key) {
 const next={...s,vars:{...s.vars},node:key};
 for(let i=0;i<20;i++){
  const n=getNode(next,next.node);
  if(!n)return {...next,status:'error',reason:'unknown_node'};
  if(n.node_type==='start'){next.node=n.config.next_node_key;continue;}
  // The original goodbye refers to a different number; private customers stay here.
  if(n.node_type==='handoff'||n.node_type==='end'||n.node_type==='send_message'){
   if(n.node_type==='send_message'&&getNode(next,n.config.next_node_key)?.node_type!=='handoff'){
    return {...next,status:'error',reason:'unsupported_message_chain'};
   }
   return {...next,status:'completed',reason:'completed',node:null};
  }
  return next;
 }
 return {...next,status:'error',reason:'node_loop'};
}
export function newRun(flow,initial,id,now=Date.now()) {
 if(!supportedFlow(flow))return null;
 const unified=flow.nodes.find(n=>n.node_key===flow.entry_node_id)?.config.next_node_key==='vehicle_interest'&&flow.nodes.some(n=>n.node_key==='capital');
 const vars={initial_message:String(initial).slice(0,1000),...(unified?initialVehicleVars(String(initial)):{})};
 return enter({status:'active',flow,vars,node:null,lastInboundId:id,lastPromptAt:now,reminded:false,botMessageIds:[]},unified&&alreadySpecified(vars)?'capital':flow.entry_node_id);
}
export function replyToRun(state,raw,id,now=Date.now()){
 if(state.status!=='active'||id===state.lastInboundId)return null;
 let s={...state,vars:{...state.vars},lastInboundId:id};
 const n=getNode(s,s.node);if(!n)return {state:{...s,status:'error'},text:''};
 const v=String(raw||'').trim().slice(0,500),norm=normalize(v),menu=options(n);
 if(menu.length){
  const idx=/^\d+$/.test(v)?Number(v)-1:-1;
  const picked=menu[idx]||menu.find(o=>normalize(o.title)===norm||normalize(o.reply_id)===norm);
  if(!picked)return {state:s,text:''};
  if(n.config.save_var_key)s.vars[n.config.save_var_key]=picked.title;
  if(n.node_key==='capital')s.vars=clearOpening(s.vars);
  s=enter(s,picked.next_node_key);
 }else{
  const val=v;
  if(!val)return {state:s,text:''};
  if(n.node_key==='vehicle_interest'&&n.config.var_key==='vehiculo'){
   const result=takeVehicleReply(s.vars,val);s.vars=result.vars;
   s=enter(s,result.refine?n.node_key:n.config.next_node_key);
  }else{
   if(n.config.var_key)s.vars[n.config.var_key]=val;
   s=enter(s,n.config.next_node_key);
  }
 }
 s={...s,lastPromptAt:now,reminded:false};
 return {state:s,text:s.status==='completed'?'¡Gracias'+(s.vars.nombre?', '+s.vars.nombre:'')+'! Ya registramos tu consulta. Tu asesor de Valle Automotores continuará la atención por este mismo WhatsApp.':s.status==='active'?promptFor(s):''};
}
export function idleAction(s,now=Date.now()){
 if(s.status!=='active')return null;
 const elapsed=now-s.lastPromptAt;
 if(elapsed>=600000)return {state:{...s,status:'timeout',reason:'idle_after_reminder'},text:''};
 if(elapsed>=300000&&!s.reminded)return {state:{...s,reminded:true},text:promptFor(s)};
 return null;
}
