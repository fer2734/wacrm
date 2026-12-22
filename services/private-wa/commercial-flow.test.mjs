import test from 'node:test';
import assert from 'node:assert/strict';
import {newRun,replyToRun,promptFor,idleAction,isCommercialOpening,supportedFlow} from './commercial-flow.mjs';
const flow={entry_node_id:'start',nodes:[
 {node_key:'start',node_type:'start',config:{next_node_key:'vehicle'}},
 {node_key:'vehicle',node_type:'send_buttons',config:{text:'Vehículo',save_var_key:'tipo_vehiculo',buttons:[{title:'AUTO',reply_id:'auto',next_node_key:'cuota'}]}},
 {node_key:'cuota',node_type:'collect_input',config:{prompt_text:'Cuota',var_key:'cuota',next_node_key:'despedida'}},
 {node_key:'despedida',node_type:'send_message',config:{text:'Otro número',next_node_key:'handoff'}},
 {node_key:'handoff',node_type:'handoff',config:{round_robin:true}}
]};
test('uses graph but never executes handoff or cross-number goodbye',()=>{
 let s=newRun(flow,'Quiero información','m1',0);assert.match(promptFor(s),/1\. AUTO/);
 s=replyToRun(s,'1','m2',100).state;assert.equal(s.vars.tipo_vehiculo,'AUTO');
 const r=replyToRun(s,'500','m3',200);assert.equal(r.state.vars.cuota,'500');
 assert.equal(r.state.status,'completed');assert.match(r.text,/mismo WhatsApp/);assert.doesNotMatch(r.text,/Otro número/);
 assert.equal(replyToRun(r.state,'hola','m4'),null);
});
test('five and ten minute timers share original prompt timestamp',()=>{
 const s=newRun(flow,'Auto','m1',0);
 assert.equal(idleAction(s,299999),null);
 const reminder=idleAction(s,300000);assert.equal(reminder.state.reminded,true);
 assert.equal(idleAction(reminder.state,400000),null);
 assert.equal(idleAction(reminder.state,600000).state.status,'timeout');
 const reply=replyToRun(reminder.state,'auto','m2',400000).state;
 assert.equal(reply.reminded,false);assert.equal(idleAction(reply,699999),null);
});
test('personal greeting does not activate and invalid replies do not advance',()=>{
 assert.equal(isCommercialOpening('Hola, ¿cómo estás?'),false);
 assert.equal(isCommercialOpening('¡Hola! Quiero más información'),true);
 const s=newRun(flow,'Auto','m1',0);
 const invalid=replyToRun(s,'barco','m2',1);assert.equal(invalid.state.node,'vehicle');assert.equal(invalid.text,'');assert.equal(invalid.state.lastPromptAt,0);
 assert.equal(replyToRun(s,'auto','m1',1),null);
 assert.equal(supportedFlow({...flow,nodes:[...flow.nodes,{node_key:'x',node_type:'http_request',config:{}}]}),false);
});

test('short greetings and generic enquiries qualify as openings',()=>{
 for(const input of ['Hola','¡Hola! 👋','Holaaa','Buenas','Buen día','Buenos días','Buenas tardes','Hola buenas noches','Info','Información','Más info','¿Me pasás más info?','Hola quiero información','Me gustaría recibir más información sobre esto','¿Me contás cómo funciona?','¿Cómo funciona?','Me interesa','Quisiera consultar','¿Cuáles son los requisitos?']){
  assert.equal(isCommercialOpening(input),true,input);
 }
 for(const input of ['Hola, ¿cómo estás?','Te equivocaste de número','Soy tu primo','Feliz cumpleaños','Gracias','', '👋']){
  assert.equal(isCommercialOpening(input),false,input);
 }
});

test('invalid options do not repeat and only one reminder is sent',()=>{
 const s=newRun(flow,'Busco un auto y tengo 500 mil','m1',0);
 assert.equal(s.node,'vehicle');assert.equal(s.vars.cuota,undefined);
 const invalid=replyToRun(s,'Quiero un auto','m2',100);assert.equal(invalid.text,'');
 const reminder=idleAction(invalid.state,300000);assert.equal(reminder.text,promptFor(s));
 const again=replyToRun(reminder.state,'barco','m3',400000);assert.equal(again.text,'');assert.equal(idleAction(again.state,500000),null);assert.equal(idleAction(again.state,600000).state.status,'timeout');
});


const adaptive={entry_node_id:'start',nodes:[
 {node_key:'start',node_type:'start',config:{next_node_key:'vehicle_interest'}},
 {node_key:'vehicle_interest',node_type:'collect_input',config:{prompt_text:'¡Hola! ¿Qué estás buscando: auto, moto o camioneta?',var_key:'vehiculo',next_node_key:'capital'}},
 {node_key:'capital',node_type:'send_buttons',config:{text:'¿Contás con capital?',save_var_key:'tiene_capital',buttons:[{title:'NO',reply_id:'no',next_node_key:'cuota'}]}},
 {node_key:'cuota',node_type:'collect_input',config:{prompt_text:'Cuota',var_key:'cuota',next_node_key:'despedida'}},
 {node_key:'despedida',node_type:'send_message',config:{text:'Otro número',next_node_key:'handoff'}},
 {node_key:'handoff',node_type:'handoff',config:{round_robin:true}}
]};
test('asks one detail after a generic vehicle reply and preserves both answers',()=>{
 let s=newRun(adaptive,'¿Cuál es el precio del vehículo?','a1',0);
 assert.match(promptFor(s),/orientarte con el precio/);
 let r=replyToRun(s,'Hola me interesa comprar un auto','a2',1);
 assert.equal(r.state.node,'vehicle_interest');assert.match(r.text,/algún modelo en mente/);
 assert.equal(r.state.vars.vehiculo,'Hola me interesa comprar un auto');
 r=replyToRun(r.state,'Toyota Corolla 2017','a3',2);
 assert.equal(r.state.node,'capital');assert.match(r.state.vars.vehiculo,/Corolla 2017/);
});
test('does not repeat the clarification if the customer remains undecided',()=>{
 let s=newRun(adaptive,'Hola','a1',0);
 s=replyToRun(s,'Una camioneta','a2',1).state;
 s=replyToRun(s,'No sé, cualquiera','a3',2).state;
 assert.equal(s.node,'capital');assert.match(s.vars.vehiculo,/cualquiera/);
});
test('specific model or explicit no preference needs no clarification',()=>{
 for(const text of ['Honda Tornado 300','Toyota Hilux 2017','No lo sé, cualquier auto','Un Volkswagen Gol Trend']){
  const s=newRun(adaptive,'Hola','a1',0);
  assert.equal(replyToRun(s,text,'a2',1).state.node,'capital',text);
 }
});
test('uses a clear initial model and avoids treating a trade-in as the desired model',()=>{
 const s=newRun(adaptive,'¿Cuánto sale una Toyota Hilux 2017?','a1',0);
 assert.equal(s.node,'capital');assert.match(promptFor(s),/orientarte con el precio/);
 assert.match(s.vars.vehiculo,/Hilux 2017/);
 const next=replyToRun(s,'NO','a2',1).state;
 assert.equal(next.vars._intake_opening,undefined);assert.equal(next.node,'cuota');
 const trade=newRun(adaptive,'Tengo una Hilux para entregar, busco un auto','a1',0);
 assert.equal(trade.node,'vehicle_interest');assert.equal(trade.vars.vehiculo,undefined);
});
test('responds to a generic initial interest without asking for the type again',()=>{
 const s=newRun(adaptive,'Hola me interesa comprar un auto','a1',0);
 assert.equal(s.node,'vehicle_interest');assert.match(promptFor(s),/algún modelo en mente/);
 const r=replyToRun(s,'No lo sé','a2',1);
 assert.equal(r.state.node,'capital');assert.match(r.state.vars.vehiculo,/auto/);
});
