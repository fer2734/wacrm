import {beforeEach,expect,it,vi} from "vitest";
import {createFakeDb,type FakeTables} from "./fake-db.test-helper";
import type {ParsedInbound} from "./types";

const h=vi.hoisted(()=>({db:null as unknown,tables:{} as FakeTables,text:vi.fn(),buttons:vi.fn(),assignments:vi.fn()}));
vi.mock("./admin-client",()=>({supabaseAdmin:()=>h.db}));
vi.mock("./meta-send",()=>({engineSendText:(...a:unknown[])=>h.text(...a),engineSendInteractiveButtons:(...a:unknown[])=>h.buttons(...a),engineSendInteractiveList:vi.fn(),engineSendMedia:vi.fn()}));
import {dispatchInboundToFlows} from "./engine";

const nodes=[
 {node_key:"start",node_type:"start",config:{next_node_key:"vehicle"}},
 {node_key:"vehicle",node_type:"send_buttons",config:{text:"¿Qué vehículo buscás?",save_var_key:"tipo_vehiculo",buttons:[{reply_id:"auto",title:"AUTO",next_node_key:"auto_busqueda"}]}},
 {node_key:"auto_busqueda",node_type:"collect_input",config:{prompt_text:"¿Qué autos y de qué años buscás?",var_key:"vehiculo",next_node_key:"capital_inversion"}},
 {node_key:"capital_inversion",node_type:"collect_input",config:{prompt_text:"¿Cuánto capital querés invertir o qué auto querés entregar para la compra?",var_key:"capital",next_node_key:"nombre"}},
 {node_key:"nombre",node_type:"collect_input",config:{prompt_text:"¿Cómo te llamás?",var_key:"nombre",next_node_key:"localidad"}},
 {node_key:"localidad",node_type:"collect_input",config:{prompt_text:"¿De qué localidad sos?",var_key:"localidad",next_node_key:"despedida"}},
 {node_key:"despedida",node_type:"send_message",config:{text:"¡Gracias, {{vars.nombre}}! Un asesor se comunicará con vos.",next_node_key:"handoff"}},
 {node_key:"handoff",node_type:"handoff",config:{round_robin:true}}
];
let seq=0;
function inbound(message:ParsedInbound,first=false){
 return dispatchInboundToFlows({accountId:"account",userId:"owner",contactId:"contact",conversationId:"chat",message,isFirstInboundMessage:first});
}
const text=(value:string,first=false)=>inbound({kind:"text",text:value,meta_message_id:"m"+(++seq)},first);
const media=(type:string,first=false)=>inbound({kind:"non_text",content_type:type,meta_message_id:"m"+(++seq)},first);
beforeEach(()=>{
 seq=0;vi.clearAllMocks();h.text.mockResolvedValue({whatsapp_message_id:"sent"});h.buttons.mockResolvedValue({whatsapp_message_id:"button"});
 h.tables={conversations:[{id:"chat",account_id:"account",assigned_agent_id:null,ai_autoreply_disabled:false}],flows:[{id:"flow",name:"Intake",user_id:"owner",account_id:"account",entry_node_id:"start",status:"active",trigger_type:"first_inbound_message",trigger_config:{sales_intake:true},fallback_policy:{on_unknown_reply:"ignore",max_reprompts:0,on_timeout_hours:24,on_exhaust:"handoff"}}],flow_nodes:nodes.map((n,i)=>({...n,id:"node"+i,flow_id:"flow"})),flow_runs:[],flow_run_events:[],messages:[]};
 const db=createFakeDb(h.tables);h.db={...db,rpc:async(name:string,args:Record<string,unknown>)=>{if(name==="assign_next_sales_agent"){h.assignments(args);Object.assign(h.tables.conversations[0],{assigned_agent_id:"advisor",ai_autoreply_disabled:true});}return {data:"advisor",error:null};}};
});
async function untilName(){
 await text("Información",true);
 await inbound({kind:"interactive_reply",reply_id:"auto",reply_title:"AUTO",meta_message_id:"selection"});
 await text("Ford Focus");await text("Tengo un Fiat Uno 2014");
 expect(h.tables.flow_runs[0].current_node_key).toBe("nombre");
}
it("keeps unsupported, image, audio, location and other attachments out of captured commercial fields",async()=>{
 await untilName();const sent=h.text.mock.calls.length;
 for(const type of ["unsupported","image","video","audio","document","location","sticker"])await media(type);
 await text("[Unsupported message type: unsupported]");await text("25 de mayo");await text("La pampa");await text("¿De dónde son?");
 const run=h.tables.flow_runs[0];
 expect(run.current_node_key).toBe("nombre");expect((run.vars as Record<string,unknown>).nombre).toBeUndefined();expect(h.text).toHaveBeenCalledTimes(sent);expect(h.assignments).not.toHaveBeenCalled();
 await text("Martín Pérez");expect(run.current_node_key).toBe("localidad");
 await media("image");await text("25 de Mayo, La Pampa");
 expect(h.assignments).toHaveBeenCalledTimes(1);
 expect(h.assignments.mock.calls[0][0].p_summary).toContain("Nombre: Martín Pérez");
 expect(h.assignments.mock.calls[0][0].p_summary).toContain("Localidad: 25 de Mayo, La Pampa");
 expect(h.text.mock.calls.at(-1)?.[0].text).toContain("¡Gracias, Martín Pérez!");
 await text("Gracias");expect(h.assignments).toHaveBeenCalledTimes(1);
});
it("starts the greeting on an unsupported first message, without capturing it",async()=>{
 await media("unsupported",true);expect(h.buttons).toHaveBeenCalledTimes(1);expect(h.tables.flow_runs[0].vars).toEqual({});
});
it("hands off an initial voice message without inventing a name",async()=>{
 await media("audio",true);expect(h.assignments).toHaveBeenCalledTimes(1);expect(h.assignments.mock.calls[0][0].p_summary).not.toContain("Nombre:");
});
it("never includes a previously captured placeholder in the farewell or summary",async()=>{
 await untilName();await text("Martín");(h.tables.flow_runs[0].vars as Record<string,unknown>).nombre="[Unsupported message type: unsupported]";await text("General Roca");
 expect(h.text.mock.calls.at(-1)?.[0].text).toContain("¡Gracias!");
 expect(h.assignments.mock.calls[0][0].p_summary).not.toContain("Unsupported");
});
