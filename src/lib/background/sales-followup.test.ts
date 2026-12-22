import {beforeEach,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({send:vi.fn(),rpc:vi.fn(),prior:false,reminders:[] as unknown[],prompt:{content_type:'text',content_text:'¿Qué vehículo buscás?',interactive_payload:null} as Record<string,unknown>,events:[] as unknown[],updates:[] as unknown[]}));
vi.mock('@/lib/flows/admin-client',()=>({supabaseAdmin:()=>({rpc:h.rpc,from:()=>{const b={select:()=>b,eq:()=>b,contains:()=>b,maybeSingle:async()=>({data:h.prompt,error:null}),limit:async()=>({data:h.prior?[{id:'sent'}]:[],error:null}),insert:async(row:unknown)=>{h.events.push(row);return {error:null}},update:(row:unknown)=>{h.updates.push(row);return b},then:(resolve:(v:unknown)=>unknown)=>resolve({error:null})};return b}})}));
vi.mock('@/lib/flows/meta-send',()=>({engineSendText:(...args:unknown[])=>h.send(...args),engineSendInteractiveButtons:(...args:unknown[])=>h.send(...args),engineSendInteractiveList:(...args:unknown[])=>h.send(...args)}));
import {processIdleSalesRuns} from './sales-followup';
const run={id:'run',account_id:'account',user_id:'owner',contact_id:'contact',conversation_id:'chat',vars:{nombre:'Cliente',vehiculo:'Hilux'}};
beforeEach(()=>{vi.clearAllMocks();h.prior=false;h.reminders=[];h.prompt={content_type:'text',content_text:'¿Qué vehículo buscás?',interactive_payload:null};h.events=[];h.updates=[];h.send.mockResolvedValue({whatsapp_message_id:'sent'});h.rpc.mockImplementation(async(name:string)=>name==='claim_idle_sales_runs'?{data:[run],error:null}:{data:true,error:null})});
it('sends the handoff notice before assigning and includes the captured summary',async()=>{await processIdleSalesRuns();expect(h.send.mock.calls[0][0].text).toBe('¡Gracias por tu consulta! Un asesor comercial continuará la atención y te ayudará a encontrar la mejor opción. Puede contactarte desde otro número.');expect(h.send.mock.invocationCallOrder[0]).toBeLessThan(h.rpc.mock.invocationCallOrder[1]);expect(h.rpc).toHaveBeenCalledWith('assign_next_sales_agent',expect.objectContaining({p_summary:expect.stringContaining('Hilux')}));expect(h.events).toContainEqual(expect.objectContaining({event_type:'timeout',payload:expect.objectContaining({notice_sent:true,assigned:true})}))});
it('does not repeat a successfully sent notice when retrying assignment',async()=>{h.prior=true;await processIdleSalesRuns();expect(h.send).not.toHaveBeenCalled();expect(h.rpc).toHaveBeenCalledWith('assign_next_sales_agent',expect.anything())});
it('still assigns a lead when Meta cannot deliver the notice',async()=>{const log=vi.spyOn(console,'error').mockImplementation(()=>{});h.send.mockRejectedValue(new Error('Meta unavailable'));await processIdleSalesRuns();expect(h.rpc).toHaveBeenCalledWith('assign_next_sales_agent',expect.anything());expect(h.events).toContainEqual(expect.objectContaining({payload:expect.objectContaining({notice_sent:false,assigned:true})}));log.mockRestore()});
it('does not send or assign when the claim fails',async()=>{h.rpc.mockResolvedValue({error:{message:'Database unavailable'}});await expect(processIdleSalesRuns()).rejects.toThrow('Database unavailable');expect(h.send).not.toHaveBeenCalled()});


it('records an unassigned lead honestly when no advisors are enabled',async()=>{h.rpc.mockImplementation(async(name:string)=>name==='claim_idle_sales_runs'?{data:[run],error:null}:{data:null,error:null});await processIdleSalesRuns();expect(h.updates).toContainEqual({end_reason:'no_enabled_sales_agents'});expect(h.events).toContainEqual(expect.objectContaining({payload:expect.objectContaining({assigned:false,no_enabled_sales_agents:true})}));});


it('checks only the five-minute handoff when there is nothing due',async()=>{
 h.rpc.mockResolvedValue({data:[],error:null});
 await processIdleSalesRuns();
 expect(h.rpc.mock.calls).toEqual([['claim_idle_sales_runs']]);
 expect(h.send).not.toHaveBeenCalled();
});
