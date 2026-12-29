"use client";

import { useEffect, useState } from "react";
import { ClipboardList, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

import {botSummaryGroups,type SummaryFields} from "@/lib/inbox/bot-summary";

export function BotIntakeSummary({ conversationId, contactId, showHeading = true }: { conversationId: string; contactId?: string; showHeading?: boolean }) {
  const [vars, setVars] = useState<SummaryFields | null>(null);
  const [salesInfo, setSalesInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    let request = 0;
    const db = createClient();
    const load = async () => {
      const current = ++request;
      const isCurrent = () => active && request === current;
      setLoading(true);
      setError(null);
      setVars(null);
      setSalesInfo(null);

      // Independent reads: a failure querying commercial info must not
      // suppress a valid bot summary (or leave it indefinitely loading).
      if (contactId) {
        void Promise.resolve(db.from("contacts").select("sales_info").eq("id",contactId).maybeSingle())
          .then(result => { if (isCurrent() && !result.error) setSalesInfo(result.data?.sales_info ?? null); })
          .catch(() => { /* Commercial info is optional here. */ });
      }

      try {
        // The browser fetch layer can abort during a navigation/cache reset
        // even after PostgREST has returned 200. Retry only read-only,
        // transient failures, never bypass account/session permissions.
        const fetchSummary = () => db.rpc("get_conversation_intake_summary", { p_conversation_id: conversationId });
        const waitToRetry = () => new Promise(resolve => setTimeout(resolve, 600));
        let response;
        let retried = false;
        try {
          response = await fetchSummary();
        } catch {
          await waitToRetry();
          if (!isCurrent()) return;
          retried = true;
          response = await fetchSummary();
        }
        if (!retried && response.error && response.error.code !== "42501" && response.status !== 401 && response.status !== 403 &&
          (response.status === 0 || response.status === 408 || response.status === 429 || response.status >= 500 || !response.error.code)) {
          await waitToRetry();
          if (!isCurrent()) return;
          response = await fetchSummary();
        }
        if (!isCurrent()) return;
        if (response.error) {
          console.warn("[bot-summary] read failed", { status: response.status, code: response.error.code });
          setError(response.status === 401 ? "Tu sesión necesita actualizarse. Volvé a iniciar sesión."
            : response.status === 403 || response.error.code === "42501" ? "No tenés acceso al resumen de esta conversación."
            : "No se pudo consultar el resumen del bot.");
          return;
        }
        const data = response.data;
        setVars(data && typeof data === "object" && !Array.isArray(data) ? data as SummaryFields : {});
      } catch {
        if (isCurrent()) setError("No se pudo consultar el resumen del bot.");
      } finally {
        if (isCurrent()) setLoading(false);
      }
    };
    void load();
    const refresh=()=>void load();
    window.addEventListener("wacrm:sales-info-changed",refresh);
    return () => { active = false; window.removeEventListener("wacrm:sales-info-changed",refresh); };
  }, [conversationId,contactId,retryKey]);

  const groups = botSummaryGroups(vars);

  return (
    <section aria-label="Resumen Bot" className="min-w-0 shrink-0 bg-card px-2 py-1.5">
      {showHeading&&<h3 className="mb-1 flex items-center gap-1 text-xs font-semibold text-foreground">
        <ClipboardList className="size-3.5 shrink-0 text-primary" /> Resumen Bot
      </h3>}
      {salesInfo!==null && <div className="mb-1.5 rounded-md border border-border bg-muted/40 px-1.5 py-1"><p className="text-[10px] font-semibold text-muted-foreground">Información comercial actualizada</p><p className="whitespace-pre-wrap break-words text-[11px] leading-tight [overflow-wrap:anywhere]">{salesInfo||"Sin información"}</p></div>}
      {loading ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando resumen...</p>
        : error ? <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="text-xs text-destructive">{error}</p><button type="button" className="text-xs font-semibold text-primary underline underline-offset-2" onClick={()=>setRetryKey(value=>value+1)}>Reintentar</button></div>
        : groups.length === 0 ? <p className="text-xs text-muted-foreground">No hay respuestas del flujo registradas.</p>
        : <div className="space-y-1 rounded-md border border-border bg-muted/25 px-1.5 py-1.5">
            {groups.map(group=><div key={group.title} className="min-w-0 border-b border-border/70 pb-1 last:border-0 last:pb-0">
              <h4 className="mb-0.5 text-[10px] font-semibold text-primary">{group.title}</h4>
              <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                {group.rows.map(row=><div key={row.key} className={`min-w-0 text-[11px] leading-[1.3] [overflow-wrap:anywhere] ${row.wide||row.value.length>28?"col-span-2":""}`}>
                  <dt className="inline font-medium text-muted-foreground">{row.label}: </dt>
                  <dd className="inline whitespace-pre-wrap font-semibold text-foreground">{row.value}</dd>
                </div>)}
              </dl>
            </div>)}
          </div>}
    </section>
  );
}
