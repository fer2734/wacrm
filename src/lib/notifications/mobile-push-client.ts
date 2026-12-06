"use client";
const KEY="valle:mobile-push";
export function pushEnabled(){try{return localStorage.getItem(KEY)==="1";}catch{return false;}}
async function registration(){
  if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))throw new Error("Abrí el CRM en Chrome o en un navegador compatible.");
  await navigator.serviceWorker.register("/crm-notifications-sw.js",{scope:"/"});
  return navigator.serviceWorker.ready;
}
async function call(method:string,body?:object){
  const res=await fetch("/api/mobile/push",{method,headers:{"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});
  const result=await res.json();if(!res.ok)throw new Error(result.error||"No se pudo configurar push.");return result;
}
export async function enableMobilePush(){
  if(!("Notification" in window))throw new Error("Este navegador no permite notificaciones.");
  if(await Notification.requestPermission()!=="granted")throw new Error("Permití las notificaciones del sitio en el navegador.");
  const reg=await registration(), {publicKey}=await call("GET");
  const raw=Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/")+"="),c=>c.charCodeAt(0));
  let sub=await reg.pushManager.getSubscription();
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:raw});
  await call("POST",sub.toJSON());
  localStorage.setItem(KEY,"1");
}
export async function disableMobilePush(){
  if(!("serviceWorker" in navigator))return;
  const reg=await navigator.serviceWorker.getRegistration("/");
  const sub=await reg?.pushManager.getSubscription();
  if(sub){await sub.unsubscribe();try{await call("DELETE",{endpoint:sub.endpoint});}catch{/* Browser subscription is already invalid. */}}
  localStorage.removeItem(KEY);
}
export async function testMobilePush(){
  const reg=await registration(),sub=await reg.pushManager.getSubscription();
  if(!sub)throw new Error("Activá las notificaciones push primero.");
  await call("POST",{action:"test",endpoint:sub.endpoint});
}
