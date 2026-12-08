"use client";
import {useEffect,useState} from "react";
import {Button} from "@/components/ui/button";
import {toast} from "sonner";
import {enableMobilePush,disableMobilePush,testMobilePush,pushEnabled} from "@/lib/notifications/mobile-push-client";
import {writeBrowserNotifyPref} from "@/lib/notifications/browser-notify";
export function MobilePushCard(){
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false);
  useEffect(()=>{setEnabled(pushEnabled());},[]);
  async function run(action:"enable"|"disable"|"test"){
    setBusy(true);
    try{
      if(action==="enable"){await enableMobilePush();writeBrowserNotifyPref(false);setEnabled(true);toast.success("Notificaciones push activadas en este dispositivo.");}
      if(action==="disable"){await disableMobilePush();setEnabled(false);toast.success("Notificaciones push desactivadas.");}
      if(action==="test"){await testMobilePush();toast.success("Prueba enviada al servicio de notificaciones.");}
    }catch(e){toast.error(e instanceof Error?e.message:"No se pudo configurar.");}
    finally{setBusy(false);}
  }
  return <div className="space-y-2 rounded-md border border-border p-3">
    <p className="text-sm font-semibold">Notificaciones en el celular (push)</p>
    <p className="text-xs text-muted-foreground">Recibí avisos de clientes asignados aun con el CRM cerrado. No se muestra el texto privado en la pantalla bloqueada.</p>
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" disabled={busy} onClick={()=>void run(enabled?"disable":"enable")}>{enabled?"Desactivar en este dispositivo":"Activar en este dispositivo"}</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy||!enabled} onClick={()=>void run("test")}>Enviar prueba push</Button>
    </div>
  </div>;
}
