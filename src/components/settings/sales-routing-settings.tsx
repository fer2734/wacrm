'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';

type Advisor = { id: string; name: string; enabled: boolean };
const endpoint = '/api/account/sales-routing';

export function SalesRoutingSettings() {
  const [advisors, setAdvisors] = useState<Advisor[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    fetch(endpoint, { cache: 'no-store' }).then(async res => {
      if (!res.ok) throw new Error('No se pudo cargar la distribución.');
      const body = await res.json();
      if (!Array.isArray(body.advisors)) throw new Error('Respuesta inválida.');
      if (active) { setAdvisors(body.advisors); setFailed(false); }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [retry]);

  async function toggle(advisor: Advisor) {
    if (busy) return;
    setBusy(advisor.id);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: advisor.id, enabled: !advisor.enabled }),
      });
      const body = await res.json();
      if (!res.ok || !Array.isArray(body.paused)) throw new Error(body.error || 'No se pudo guardar.');
      setAdvisors(current => current?.map(a => ({ ...a, enabled: !body.paused.includes(a.id) })) ?? null);
      toast.success('Distribución actualizada.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar.');
      setRetry(n => n + 1);
    } finally { setBusy(null); }
  }

  const enabledCount = advisors?.filter(a => a.enabled).length ?? 0;
  return <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
    <header>
      <h2 className="text-lg font-semibold">Distribución de clientes</h2>
      <p className="mt-1 text-sm text-muted-foreground">Elegí qué asesores reciben nuevos clientes de la bandeja principal. Los habilitados reciben un cliente por turno.</p>
    </header>
    {failed ? <div className="space-y-2 text-sm"><p>No se pudo cargar la configuración.</p><button type="button" className="rounded-lg border px-3 py-2" onClick={() => {setFailed(false);setRetry(n => n+1);}}>Reintentar</button></div>
      : advisors === null ? <p className="text-sm text-muted-foreground">Cargando asesores…</p>
      : <>
        <p className="text-xs text-muted-foreground">{enabledCount} de {advisors.length} asesores habilitados</p>
        <div className="divide-y divide-border rounded-lg border border-border">
          {advisors.map(a => <div key={a.id} className="flex items-center justify-between gap-2 p-3">
            <span className="min-w-0 break-words text-sm font-medium">{a.name}</span>
            <button type="button" role="switch" aria-checked={a.enabled} aria-label={'Recibir clientes: ' + a.name} disabled={busy !== null}
              onClick={() => void toggle(a)}
              className={'shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-60 ' + (a.enabled ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'border-border bg-muted text-muted-foreground')}>
              {busy === a.id ? 'Guardando…' : a.enabled ? 'Recibe clientes' : 'Pausado'}
            </button>
          </div>)}
          {advisors.length === 0 && <p className="p-3 text-sm text-muted-foreground">No hay asesores registrados.</p>}
        </div>
        {enabledCount === 0 && <p role="status" className="rounded-lg border border-amber-500/40 p-3 text-sm">Sin asesores habilitados: los nuevos clientes quedarán pendientes y sin asignar para atención manual.</p>}
        <p className="text-xs text-muted-foreground">Los cambios se guardan automáticamente. No modifican los clientes ya asignados ni las bandejas privadas. El administrador no participa del reparto.</p>
      </>}
  </section>;
}
