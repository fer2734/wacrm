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
            <div className="flex shrink-0 items-center gap-3">
              <span className="text-xs text-muted-foreground" aria-live="polite">{busy === a.id ? 'Guardando…' : a.enabled ? 'Activo' : 'Pausado'}</span>
              <button type="button" role="switch" aria-checked={a.enabled} aria-label={'Recibir clientes: ' + a.name} disabled={busy !== null}
                onClick={() => void toggle(a)}
                className="inline-flex h-11 w-14 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">
                <span aria-hidden="true" className={'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ' + (a.enabled ? 'bg-emerald-600' : 'bg-slate-400 dark:bg-slate-600')}>
                  <span className={'absolute left-1 size-5 rounded-full bg-white shadow-sm transition-transform ' + (a.enabled ? 'translate-x-5' : 'translate-x-0')} />
                </span>
              </button>
            </div>
          </div>)}
          {advisors.length === 0 && <p className="p-3 text-sm text-muted-foreground">No hay asesores registrados.</p>}
        </div>
        {enabledCount === 0 && <p role="status" className="rounded-lg border border-amber-500/40 p-3 text-sm">Sin asesores habilitados: los nuevos clientes quedarán pendientes y sin asignar para atención manual.</p>}
        <p className="text-xs text-muted-foreground">Los cambios se guardan automáticamente. No modifican los clientes ya asignados ni las bandejas privadas. El administrador no participa del reparto.</p>
      </>}
  </section>;
}
