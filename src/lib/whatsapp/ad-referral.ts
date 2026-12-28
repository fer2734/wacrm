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
