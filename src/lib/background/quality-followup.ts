import { supabaseAdmin } from '@/lib/flows/admin-client';
import { engineSendText } from '@/lib/flows/meta-send';

export const QUALITY_MESSAGES = {
  1: 'Hola, queremos saber si recibiste el asesoramiento que estabas buscando y si te quedó alguna duda o necesitás ayuda para avanzar con la compra de tu próximo vehículo.',
  2: 'Hola, volvemos a consultarte si necesitás que un asesor te ayude con alguna duda o con los próximos pasos para la compra de tu vehículo. ¿Querés que retomemos tu consulta?',
} as const;

type Followup = { account_id: string; contact_id: string; conversation_id: string; user_id: string; phase: 1 | 2 };
class NoLongerEligible extends Error {}

export async function processQualityFollowups() {
  const db = supabaseAdmin();
  const { data, error } = await db.rpc('valle_claim_quality_followups');
  if (error) throw new Error('Quality follow-up claim failed: ' + error.message);

  for (const job of (data ?? []) as Followup[]) {
    const finish = async (fields: Record<string, unknown>) => {
      const { error: writeError } = await db.from('valle_quality_followup_outbox')
        .update(fields).match({ account_id: job.account_id, contact_id: job.contact_id, phase: job.phase, status: 'sending' });
      if (writeError) throw new Error('Quality follow-up result write failed');
    };
    const beforeSend = async () => {
      // Recheck the latest inbound message, archived/closed stages, business
      // hours and the Meta window immediately before each Meta API attempt.
      const { data: allowed, error: checkError } = await db.rpc('valle_quality_followup_allowed', {
        p_conversation: job.conversation_id, p_phase: job.phase,
      });
      if (checkError) throw new Error('Quality follow-up validation failed');
      if (allowed !== true) throw new NoLongerEligible();
    };

    let result: { whatsapp_message_id: string };
    try {
      result = await engineSendText({
        accountId: job.account_id, userId: job.user_id, contactId: job.contact_id,
        conversationId: job.conversation_id, text: QUALITY_MESSAGES[job.phase], beforeSend,
      });
    } catch (error) {
      // Never re-send an ambiguous request: Meta may already have accepted it.
      await finish({ status: error instanceof NoLongerEligible ? 'skipped' : 'uncertain' });
      if (!(error instanceof NoLongerEligible)) console.warn('[quality-followup] dispatch uncertain');
      continue;
    }
    await finish({ status: 'sent', sent_at: new Date().toISOString(), whatsapp_message_id: result.whatsapp_message_id });
  }
  return (data ?? []).length;
}
