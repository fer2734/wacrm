"use client";
import {useEffect,useState} from "react";
import {useAuth} from "@/hooks/use-auth";
import {Button} from "@/components/ui/button";
import {toast} from "sonner";

function decodeKey(value:string){
 const normalized=value.replace(/-/g,"+").replace(/_/g,"/");
 const bytes=atob(normalized+"=".repeat((4-normalized.length%4)%4));
 return Uint8Array.from(bytes,c=>c.charCodeAt(0));
}
export async function removeDevicePush(){
 if(!("serviceWorker" in navigator))return;
 const reg=await navigator.serviceWorker.getRegistration("/");
 const sub=await reg?.pushManager?.getSubscription();if(!sub)return;
 try{await fetch("/api/push",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({endpoint:sub.endpoint}),keepalive:true,signal:AbortSignal.timeout(3000)});}finally{await sub.unsubscribe();}
}
export function PushDeviceSettings(){
 const {user,accountId}=useAuth();
 const [available,setAvailable]=useState(false),[active,setActive]=useState(false),[busy,setBusy]=useState(false);
 useEffect(()=>{
  if(!user?.id||!accountId)return;
  const supported="serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window&&window.isSecureContext;
  setAvailable(supported);if(!supported)return;
  let alive=true;
  void navigator.serviceWorker.getRegistration("/").then(async reg=>{
   const sub=await reg?.pushManager?.getSubscription();
   if(!sub||!alive||Notification.permission!=="granted")return;
   const res=await fetch("/api/push",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(sub.toJSON())}).catch(()=>null);
   if(alive)setActive(!!res?.ok);
  }).catch(()=>{});
  return()=>{alive=false};
 },[user?.id,accountId]);
 if(!available)return <p className="text-xs text-muted-foreground">Si tu navegador no admite avisos push, abrí Valle CRM en un navegador compatible. En iPhone, instalalo en la pantalla de inicio.</p>;
 async function toggle(){
  if(busy)return;setBusy(true);
  try{
   if(active){await removeDevicePush();setActive(false);toast.success("Avisos desactivados en este dispositivo");return;}
   if(await Notification.requestPermission()!=="granted"){toast.error("Habilitá los permisos de notificaciones en tu dispositivo");return;}
   const keyResponse=await fetch("/api/push",{cache:"no-store"});
   if(!keyResponse.ok)throw new Error("El servicio de avisos todavía no está disponible");
   const {publicKey}=await keyResponse.json();
   await navigator.serviceWorker.register("/valle-crm-sw.js",{scope:"/"});
   const reg=await navigator.serviceWorker.ready;
   let sub=await reg.pushManager.getSubscription();
   if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeKey(publicKey)});
   const send=()=>fetch("/api/push",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(sub!.toJSON())});
   let response=await send();
   if(response.status===409){await sub.unsubscribe();sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeKey(publicKey)});response=await send();}
   if(!response.ok)throw new Error("No se pudo registrar el dispositivo");
   setActive(true);toast.success("Avisos push activados");
  }catch(err){toast.error(err instanceof Error?err.message:"No se pudieron activar los avisos");}finally{setBusy(false);}
 }
 return <div className="flex items-center justify-between gap-3 rounded-lg border p-3"><div><strong className="text-sm">Notificaciones push</strong><p className="text-xs text-muted-foreground">Asignaciones, derivaciones, seguimientos, agenda, chat interno y alertas técnicas. Sin mensajes normales de WhatsApp.</p></div><Button size="sm" variant={active?"outline":"default"} disabled={busy} onClick={()=>void toggle()}>{busy?"...":active?"Desactivar":"Activar"}</Button></div>;
}
