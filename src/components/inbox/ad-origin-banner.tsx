"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Megaphone, Copy } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { selectConversationAdOrigin, type AdOriginCandidate } from "@/lib/whatsapp/ad-referral";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { Message } from "@/types";

export function AdOriginBanner({ conversationId, messages, resyncToken }: {
  conversationId: string; messages: Message[]; resyncToken: number;
}) {
  const [result, setResult] = useState<{ conversationId: string; origin: AdOriginCandidate | null; failed: boolean } | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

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
        setResult({ conversationId, origin: row ? { ...row, conversation_id: conversationId, sender_type: "customer" } : null, failed: !!error });
      });
    return () => { active = false; controller.abort(); };
  }, [conversationId, resyncToken]);

  const saved = result?.conversationId === conversationId ? result.origin : null;
  const origin = selectConversationAdOrigin(conversationId, messages, saved)?.referral;
  // No placeholder on chats with no confirmed referral; a real attribution is
  // displayed once, rather than repeated when more inbound messages arrive.
  if (!origin) {
    if (result?.conversationId !== conversationId || !result.failed) return null;
    return <div className="shrink-0 border-b border-border bg-card px-2 py-1 text-[11px] text-muted-foreground" role="status">No se pudo verificar la publicación de origen</div>;
  }
  const title = origin.headline || origin.body || (origin.source_id ? "ID " + origin.source_id : "Referencia de Meta");
  const body = origin.body && origin.body !== title ? origin.body : undefined;
  const url = origin.source_url;
  async function copyLink() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Enlace copiado");
    } catch { toast.error("Seleccioná y copiá el enlace de la publicación"); }
  }
  return (
    <section className="crm-ad-origin flex min-w-0 shrink-0 items-center gap-2 border-b border-border bg-card px-2 py-1 text-[12px] lg:gap-1.5 lg:text-[11px]" aria-label="Publicación de origen">
      <Megaphone className="size-4 shrink-0 text-primary lg:size-3.5" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <span className="font-semibold leading-tight text-foreground">Publicación de origen · Meta</span>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <p className="w-full min-w-0 truncate text-muted-foreground lg:w-auto lg:flex-1" title={title}>{title}</p>
          {origin.source_id && (origin.headline || origin.body) && <span className="max-w-full break-all text-[11px] leading-tight text-muted-foreground" title={origin.source_id}>ID: {origin.source_id}</span>}
        </div>
      </div>
      <button type="button" onClick={() => setDetailsOpen(true)} className="inline-flex min-h-[44px] shrink-0 touch-manipulation items-center gap-1 rounded-md border border-primary/25 bg-primary/5 px-2 py-1 font-semibold text-primary hover:bg-primary/10 lg:min-h-7" aria-label="Ver publicación de origen">Ver <ExternalLink className="size-3.5" aria-hidden="true" /></button>
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Publicación de origen</DialogTitle>
            <DialogDescription>Referencia recibida de Meta.</DialogDescription>
          </DialogHeader>
          <p className="break-words font-semibold">{title}</p>
          {body && <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{body}</p>}
          {origin.source_id && <p className="break-all text-xs text-muted-foreground">ID de Meta: {origin.source_id}</p>}
          {url ? <>
            <label className="space-y-1 text-xs font-medium">
              <span>Enlace original</span>
              <input readOnly value={url} onFocus={event => event.currentTarget.select()} className="w-full min-w-0 select-text rounded-md border border-input bg-background p-2 text-sm" />
            </label>
            <div className="flex flex-wrap gap-2">
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] flex-1 touch-manipulation items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground lg:min-h-9">Abrir en Meta <ExternalLink className="size-4" aria-hidden="true" /></a>
              <button type="button" onClick={() => void copyLink()} className="inline-flex min-h-[44px] flex-1 touch-manipulation items-center justify-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold lg:min-h-9"><Copy className="size-4" aria-hidden="true" />Copiar enlace</button>
            </div>
            <p className="text-xs text-muted-foreground">Si Meta abre su aplicación o cierra la pestaña, copiá el enlace y abrilo desde el navegador.</p>
          </> : <p className="text-xs text-muted-foreground">Meta no proporcionó un enlace para esta referencia.</p>}
        </DialogContent>
      </Dialog>
    </section>
  );
}
