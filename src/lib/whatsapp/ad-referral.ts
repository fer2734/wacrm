/** Metadata attached by Meta to a message initiated from a promoted post or ad. */
export interface AdReferral {
  source_type: "ad" | "post";
  source_id?: string;
  source_url?: string;
  headline?: string;
  body?: string;
  ctwa_clid?: string;
  media_type?: string;
}

function bounded(value: unknown, limit: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().slice(0, limit);
  return text || undefined;
}

/** Only open HTTPS links on Meta-owned domains; never fetch arbitrary URLs. */
export function safeReferralUrl(value: unknown): string | undefined {
  const text = bounded(value, 2048);
  if (!text) return undefined;
  try {
    const url = new URL(text);
    const hosts = ["facebook.com", "fb.me", "fb.com", "instagram.com", "whatsapp.com"];
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !hosts.some(host => url.hostname === host || url.hostname.endsWith("." + host))) return undefined;
    return url.href;
  } catch { return undefined; }
}

export function parseAdReferral(value: unknown): AdReferral | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.source_type !== "ad" && raw.source_type !== "post") return null;
  const source_id = bounded(raw.source_id, 128);
  const source_url = safeReferralUrl(raw.source_url);
  const headline = bounded(raw.headline, 300);
  const body = bounded(raw.body, 1500);
  const ctwa_clid = bounded(raw.ctwa_clid, 512);
  const media_type = bounded(raw.media_type, 32);
  if (!source_id && !source_url && !headline && !body && !ctwa_clid) return null;
  return {source_type: raw.source_type, source_id, source_url, headline, body, ctwa_clid, media_type};
}

/** Only one original attribution belongs to a conversation, even when Meta
 * repeats the same referral on several inbound messages or in a fetched page. */
export type AdOriginCandidate = {
  id: string;
  conversation_id: string;
  sender_type: string;
  created_at: string;
  ad_referral?: unknown;
};
export type ConversationAdOrigin = { id: string; created_at: string; referral: AdReferral };

export function selectConversationAdOrigin(
  conversationId: string,
  messages: readonly AdOriginCandidate[],
  saved?: AdOriginCandidate | null,
): ConversationAdOrigin | null {
  let first: ConversationAdOrigin | null = null;
  function consider(row: AdOriginCandidate) {
    if (row.conversation_id !== conversationId || row.sender_type !== "customer") return;
    const referral = parseAdReferral(row.ad_referral);
    if (!referral) return;
    if (!first || row.created_at < first.created_at ||
      (row.created_at === first.created_at && row.id < first.id)) {
      first = { id: row.id, created_at: row.created_at, referral };
    }
  }
  if (saved) consider(saved);
  for (const row of messages) consider(row);
  return first;
}
