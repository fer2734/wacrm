"use client";

import { useEffect, useState } from "react";
import { ClipboardList, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type SummaryFields = Record<string, unknown>;
const labels: Array<[string, string]> = [
  ["nombre", "Nombre"],
  ["localidad", "Localidad"],
  ["tipo_vehiculo", "Vehículo"],
  ["vehiculo", "Modelo solicitado"],
  ["marca", "Marca"],
  ["modelo", "Modelo"],
  ["anios", "Año"],
  ["year", "Año"],
  ["cilindrada", "Cilindrada"],
  ["tiene_capital", "Entrega"],
  ["capital", "Capital"],
  ["tipo_operacion", "Operación"],
  ["operacion", "Operación"],
  ["cuota", "Cuota mensual"],
  ["usado", "Usado"],
  ["additional_details", "Detalles"],
];

export function BotIntakeSummary({ conversationId, contactId }: { conversationId: string; contactId?: string }) {
  const [vars, setVars] = useState<SummaryFields | null>(null);
  const [salesInfo, setSalesInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(false);
      const db = createClient();
      const [{data,error:fetchError}, infoResult] = await Promise.all([db.rpc("get_conversation_intake_summary", { p_conversation_id: conversationId }), contactId ? db.from("contacts").select("sales_info").eq("id",contactId).maybeSingle() : Promise.resolve({data:null})]);
      if (!active) return;
      setError(!!fetchError);
      setSalesInfo(infoResult.data?.sales_info ?? null);
      setVars(data && typeof data === "object" && !Array.isArray(data) ? data as SummaryFields : {});
      setLoading(false);
    };
    void load();
    const refresh=()=>void load();
    window.addEventListener("wacrm:sales-info-changed",refresh);
    return () => { active = false; window.removeEventListener("wacrm:sales-info-changed",refresh); };
  }, [conversationId,contactId]);

  const rows = labels
    .filter(([key]) => vars?.[key] != null && String(vars[key]).trim().length > 0)
    .map(([key, label]) => ({ key, label, value: String(vars?.[key]).replace(/^"|"$/g, "") }));

  return (
    <section aria-label="Resumen del BOT" className="min-w-0 shrink-0 bg-card px-2 py-1.5">
      <h3 className="mb-1 flex items-center gap-1 text-xs font-semibold text-foreground">
        <ClipboardList className="size-3.5 shrink-0 text-primary" /> Resumen del BOT
      </h3>
      {salesInfo!==null && <div className="mb-1.5 rounded-md border border-border bg-muted/40 px-1.5 py-1"><p className="text-[10px] font-semibold text-muted-foreground">Información comercial actualizada</p><p className="whitespace-pre-wrap break-words text-[11px] leading-tight [overflow-wrap:anywhere]">{salesInfo||"Sin información"}</p></div>}
      {loading ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando resumen...</p>
        : error ? <p className="text-xs text-destructive">No se pudo consultar el resumen del bot.</p>
        : rows.length === 0 ? <p className="text-xs text-muted-foreground">No hay respuestas del flujo registradas.</p>
        : <dl className="grid grid-cols-2 gap-x-2 gap-y-1 rounded-md border border-border bg-muted/25 px-1.5 py-1.5">
            {rows.map(row => <div key={row.key} className={`min-w-0 text-[11px] leading-[1.3] [overflow-wrap:anywhere] ${row.value.length>28||row.key==="usado"||row.key==="additional_details"?"col-span-2":""}`}>
              <dt className="inline font-medium text-muted-foreground">{row.label}: </dt>
              <dd className="inline whitespace-pre-wrap font-semibold text-foreground">{row.value}</dd>
            </div>)}
          </dl>}
    </section>
  );
}
