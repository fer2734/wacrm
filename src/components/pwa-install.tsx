"use client";
import { useEffect, useState } from "react";
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{outcome: string}> };
export function PwaInstall() {
  const [prompt,setPrompt] = useState<InstallEvent|null>(null);
  const [ios,setIos] = useState(false);
  const [hidden,setHidden] = useState(false);
  useEffect(() => {
    if (!window.isSecureContext) return;
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/valle-crm-sw.js", {scope:"/"}).catch(() => {});
    if (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & {standalone?:boolean}).standalone) return;
    if (sessionStorage.getItem("valle-pwa-dismissed")) return;
    setIos(/iPad|iPhone|iPod/.test(navigator.userAgent));
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as InstallEvent); };
    const onInstalled = () => { setPrompt(null); setHidden(true); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt",onPrompt); window.removeEventListener("appinstalled",onInstalled); };
  },[]);
  if (hidden || (!prompt && !ios)) return null;
  return <div role="region" aria-label="Instalar Valle CRM" className="fixed bottom-3 left-3 right-3 z-50 mx-auto flex max-w-sm items-center gap-2 rounded-xl border border-border bg-card p-3 text-card-foreground shadow-lg">
    <img src="/valle-crm-192.png" alt="" width={36} height={36} className="rounded-lg" />
    <div className="min-w-0 flex-1 text-xs"><strong className="block text-sm">Valle CRM</strong>{ios ? "En Safari: Compartir → Añadir a pantalla de inicio." : "Instalá la aplicación en tu dispositivo."}</div>
    {prompt && <button type="button" className="rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground" onClick={async()=>{try{await prompt.prompt();const choice=await prompt.userChoice;if(choice.outcome==="accepted")setHidden(true);}finally{setPrompt(null);}}}>Instalar</button>}
    <button type="button" aria-label="Cerrar" className="rounded p-2 text-sm" onClick={()=>{setHidden(true);sessionStorage.setItem("valle-pwa-dismissed","1");}}>✕</button>
  </div>;
}
