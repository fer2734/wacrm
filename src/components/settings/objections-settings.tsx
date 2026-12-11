"use client";
import {useState} from "react";
import {toast} from "sonner";
import {useAuth} from "@/hooks/use-auth";
import {createClient} from "@/lib/supabase/client";
import {useObjectionCatalog,invalidateObjections,type ObjectionOption} from "@/components/inbox/commercial-objections";
export function ObjectionsSettings(){
 const {accountId,canManageMembers}=useAuth();const {items,failed}=useObjectionCatalog();const [name,setName]=useState(""),[edit,setEdit]=useState<string|null>(null),[busy,setBusy]=useState(false);
 if(!canManageMembers)return null;
 async function save(o?:ObjectionOption){if(!accountId||busy||(!o&&!name.trim()))return;setBusy(true);try{const db=createClient();const r=o?await db.from("commercial_objections").update(edit===o.id?{label:name.trim()}:{active:!o.active}).eq("account_id",accountId).eq("id",o.id).select("id").single():await db.from("commercial_objections").insert({account_id:accountId,label:name.trim()}).select("id").single();if(r.error)throw r.error;setName("");setEdit(null);invalidateObjections();toast.success("Catálogo actualizado")}catch{toast.error("No se pudo guardar. Verificá que el nombre no esté duplicado.")}finally{setBusy(false)}}
 const input="min-w-0 flex-1 rounded-md border border-input bg-background p-2 text-sm";
 return <section className="space-y-3 rounded-xl border bg-card p-4"><h2 className="font-semibold">Objeciones comerciales</h2><p className="text-xs text-muted-foreground">Creá, modificá o desactivá opciones. Desactivar no borra el historial.</p>{failed&&<p role="alert" className="text-destructive text-xs">No se pudo cargar el catálogo.</p>}
 {!edit&&<div className="flex gap-2"><input value={name} maxLength={100} onChange={e=>setName(e.target.value)} placeholder="Nueva objeción" className={input}/><button type="button" disabled={busy||!name.trim()} onClick={()=>void save()} className="rounded bg-primary px-3 text-xs text-primary-foreground disabled:opacity-50">Agregar</button></div>}
 {items.map(o=><div key={o.id} className="flex flex-wrap items-center gap-2 border-t py-2 text-sm">{edit===o.id?<><input className={input} maxLength={100} value={name} onChange={e=>setName(e.target.value)}/><button disabled={busy||!name.trim()} onClick={()=>void save(o)} className="text-primary">Guardar</button><button onClick={()=>{setEdit(null);setName("")}}>Cancelar</button></>:<><span className="min-w-0 flex-1">{o.label}{!o.active&&<small className="block text-muted-foreground">Desactivada</small>}</span><button disabled={busy||!!edit} onClick={()=>{setEdit(o.id);setName(o.label)}} className="text-xs text-primary">Editar</button><button disabled={busy||!!edit} onClick={()=>void save(o)} className="rounded border px-2 py-1 text-xs">{o.active?"Desactivar":"Activar"}</button></>}</div>)}</section>
}
