"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Megaphone } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { parseAdReferral, type AdReferral } from "@/lib/whatsapp/ad-referral";
import type { Message } from "@/types";

type Origin = { id: string; created_at: string; ad_referral: AdReferral };

export function AdOriginBanner({ conversationId, messages, resyncToken }: {
  conversationId: string; messages: Message[]; resyncToken: number;
}) {
  const [result, setResult] = useState<{ conversationId: string; origin: Origin | null; failed: boolean } | null>(null);

  // The first recorded referral may be much older than the loaded message page.
  // Query one indexed row only when this chat is opened or explicitly resynced.
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void createClient().from("messages").select("id,created_at,ad_referral")
      .eq("conversation_id", conversationId).eq("sender_type", "customer")
      .not("ad_referral", "is", null)
      .order("created_at", { ascending: true }).order("id", { ascending: true })
      .limit(1).abortSignal(controller.signal).then(({ data, error }) => {
        if (!active) return;
        const row = data?.[0];
        const referral = parseAdReferral(row?.ad_referral);
        setResult({ conversationId, origin: row && referral ? { id: row.id, created_at: row.created_at, ad_referral: referral } : null, failed: !!error });
      });
    return () => { active = false; controller.abort(); };
  }, [conversationId, resyncToken]);

  const saved = result?.conversationId === conversationId ? result.origin : null;
  // Realtime deliveries visible in the thread update the banner immediately.
  const candidates: Origin[] = saved ? [saved] : [];
  for (const message of messages) {
    if (message.conversation_id !== conversationId || message.sender_type !== "customer") continue;
    const referral = parseAdReferral(message.ad_referral);
    if (referral) candidates.push({ id: message.id, created_at: message.created_at, ad_referral: referral });
  }
  candidates.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const origin = candidates[0]?.ad_referral;
  const pending = result?.conversationId !== conversationId;
  if (!origin) return (
    <div className="flex shrink-0 items-center gap-1.5 border-b border-border bg-card px-2 py-1 text-[11px] text-muted-foreground">
      <Megaphone className="size-3.5 shrink-0" />
      {pending ? "Buscando publicación de origen…" : result?.failed ? "No se pudo verificar la publicación de origen" : "Publicación de origen: no identificada"}
    </div>
  );
  const title = origin.headline || origin.body || (origin.source_id ? "ID " + origin.source_id : "Referencia de Meta");
  return (
    <div className="flex shrink-0 items-center gap-1.5 border-b border-border bg-card px-2 py-1 text-[11px]">
      <Megaphone className="size-3.5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <span className="font-semibold text-foreground">Publicación de origen · Meta</span>
        <p className="truncate text-muted-foreground" title={title}>{title}</p>
      </div>
      {origin.source_id && <span className="hidden max-w-28 truncate text-muted-foreground sm:inline" title={origin.source_id}>ID: {origin.source_id}</span>}
      {origin.source_url && <a href={origin.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 font-semibold text-primary hover:bg-muted" aria-label="Abrir publicación de origen en Meta">Ver <ExternalLink className="size-3" /></a>}
    </div>
  );
}
