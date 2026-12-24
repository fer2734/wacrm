"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Suggestion = { action: string; message: string | null; missingAudio: number };
type Props = { inboxId: string; linkedNumber: string; chatId: string };
const directChat = /^\d+@(c\.us|lid|s\.whatsapp\.net)$/;

export function FollowupSuggestion({ inboxId, linkedNumber, chatId }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [error, setError] = useState("");
  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);
  if (!linkedNumber || !directChat.test(chatId)) return null;

  async function generate() {
    if (requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setOpen(true);
    setBusy(true);
    setError("");
    setSuggestion(null);
    try {
      const response = await fetch("/api/private-wa/followup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inboxId, linkedNumber, chatId }), signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok || !result) {
        setError(typeof result?.error === "string" ? result.error : "No se pudo generar la sugerencia. Probá de nuevo.");
      } else {
        setSuggestion(result);
      }
    } catch {
      if (!controller.signal.aborted) setError("No se pudo consultar la IA local. Probá de nuevo.");
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setBusy(false);
      }
    }
  }

  function close() {
    requestRef.current?.abort();
    requestRef.current = null;
    setOpen(false);
    setBusy(false);
  }

  async function copy() {
    if (!suggestion?.message) return;
    try {
      await navigator.clipboard.writeText(suggestion.message);
      toast.success("Mensaje copiado");
    } catch {
      toast.error("No se pudo copiar. Podés seleccionar el texto del borrador.");
    }
  }

  return <>
    <button type="button" className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-1 text-xs font-semibold hover:bg-muted disabled:opacity-50"
      onClick={() => void generate()} disabled={busy} title="Generar una recomendación de seguimiento con IA local">
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
      Seguimiento IA
    </button>
    <Dialog open={open} onOpenChange={value => { if (!value) close(); }}>
      <DialogContent className="max-w-sm gap-3 p-4">
        <DialogHeader>
          <DialogTitle>Seguimiento IA</DialogTitle>
          <DialogDescription>Sugerencia basada en la conversación. Revisala antes de enviarla.</DialogDescription>
        </DialogHeader>
        <div aria-live="polite">
          {busy && <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Analizando el chat…</div>}
          {error && <div className="rounded-md border border-border p-3 text-sm">{error}</div>}
          {suggestion && !suggestion.message && <p className="rounded-md border border-border p-3 text-sm">
            {suggestion.action === "NO_CONTACTAR" ? "No se recomienda contactar a este cliente." : "No hay suficiente información para sugerir un mensaje."}
          </p>}
          {suggestion?.message && <div className="select-text whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-3 text-sm">{suggestion.message}</div>}
          {!!suggestion?.missingAudio && <p className="mt-2 text-xs text-muted-foreground">Audios sin transcripción en los últimos mensajes: {suggestion.missingAudio}. Revisalos antes de enviar.</p>}
        </div>
        {!busy && <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted" onClick={close}>Cerrar</button>
          {error && <button type="button" className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted" onClick={() => void generate()}>Reintentar</button>}
          {suggestion?.message && <button type="button" className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90" onClick={() => void copy()}><Copy className="size-3.5" /> Copiar mensaje</button>}
        </div>}
      </DialogContent>
    </Dialog>
  </>;
}
