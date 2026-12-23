import { beforeEach, describe, expect, it, vi } from 'vitest';
const h=vi.hoisted(()=>({rpc:vi.fn(),send:vi.fn(),update:vi.fn(),match:vi.fn()}));
vi.mock('@/lib/flows/admin-client',()=>({supabaseAdmin:()=>({rpc:h.rpc,from:()=>({update:h.update})})}));
vi.mock('@/lib/flows/meta-send',()=>({engineSendText:h.send}));
import {processQualityFollowups,QUALITY_MESSAGES} from './quality-followup';
const job={account_id:'a',contact_id:'b',conversation_id:'c',user_id:'u',phase:1};
beforeEach(()=>{
 vi.clearAllMocks();
 h.rpc.mockImplementation(async(name:string)=>name==='valle_claim_quality_followups'?{data:[job],error:null}:{data:true,error:null});
 h.update.mockReturnValue({match:h.match});
 h.match.mockResolvedValue({error:null});
 h.send.mockImplementation(async(args:{beforeSend:()=>Promise<void>})=>{await args.beforeSend();return {whatsapp_message_id:'wamid.test'}});
});
describe('quality follow-ups',()=>{
 it('sends approved wording without stopping on advisor assignment, recording Meta ID',async()=>{
  await processQualityFollowups();
  expect(h.send).toHaveBeenCalledWith(expect.objectContaining({conversationId:'c',text:QUALITY_MESSAGES[1]}));
  expect(h.send.mock.calls[0][0].stopWhenAssigned).toBeUndefined();
  expect(h.update).toHaveBeenCalledWith(expect.objectContaining({status:'sent',whatsapp_message_id:'wamid.test'}));
 });
 it('skips when stage, reply, time or Meta window changes before dispatch',async()=>{
  h.rpc.mockImplementation(async(name:string)=>name==='valle_claim_quality_followups'?{data:[job],error:null}:{data:false,error:null});
  await processQualityFollowups();
  expect(h.update).toHaveBeenCalledWith({status:'skipped'});
 });
 it('does not retry an ambiguous send',async()=>{
  h.send.mockRejectedValueOnce(new Error('network'));
  await processQualityFollowups();
  expect(h.update).toHaveBeenCalledWith({status:'uncertain'});
  expect(h.send).toHaveBeenCalledTimes(1);
 });
 it('uses distinct wording for the second phase',async()=>{
  h.rpc.mockImplementation(async(name:string)=>name==='valle_claim_quality_followups'?{data:[{...job,phase:2}],error:null}:{data:true,error:null});
  await processQualityFollowups();
  expect(h.send).toHaveBeenCalledWith(expect.objectContaining({text:QUALITY_MESSAGES[2]}));
 });
});
