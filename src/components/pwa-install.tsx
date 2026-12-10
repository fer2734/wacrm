"use client";
import { useEffect } from "react";

// Keep the service worker for existing installations and notifications.
// No install banner or CRM installation control.
export function PwaInstall() {
  useEffect(() => {
    if (!window.isSecureContext) return;
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/valle-crm-sw.js", {scope:"/"}).catch(() => {});
    const suppress = (event: Event) => event.preventDefault();
    window.addEventListener("beforeinstallprompt", suppress);
    return () => window.removeEventListener("beforeinstallprompt", suppress);
  }, []);
  return null;
}
