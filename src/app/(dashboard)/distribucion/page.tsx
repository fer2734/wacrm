"use client";

import { SalesRoutingSettings } from "@/components/settings/sales-routing-settings";
import { useAuth } from "@/hooks/use-auth";
import { canManageSalesDistribution } from "@/lib/auth/sales-distribution";

export default function DistributionPage(){
  const { accountRole, accountId, user, profileLoading } = useAuth();
  if(profileLoading) return <p className="p-3 text-sm text-muted-foreground">Cargando permisos…</p>;
  if(!canManageSalesDistribution(accountRole,accountId,user?.id))return <p role="alert" className="p-3 text-sm">No tenés permiso para administrar la distribución.</p>;
  return <main className="mx-auto max-w-4xl space-y-4">
    <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Distribución de clientes</h1>
    <SalesRoutingSettings />
  </main>;
}
