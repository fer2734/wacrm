"use client";
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {ArrowLeft,CalendarClock,Check,ChevronDown,Copy,LockKeyhole,Mic,Paperclip,Pencil,Plus,RefreshCw,Search,Send,Square,Wifi,X} from "lucide-react";
import {toast} from "sonner";
import {createClient} from "@/lib/supabase/client";
import {useAuth} from "@/hooks/use-auth";
import {needsStageReview} from "@/lib/flows/stage-review";

type Chat={chat_id:string;name:string;phone:string|null;alias:string|null;labels:{id:string;name:string;color:string|null}[];wa_note:string|null;local_note:string|null;stage:string;stage_reviewed_at:string;archived:boolean;unread_count:number;last_message:string|null;last_message_at:string|null};
type PrivateNote={id:string;body:string;audio_path:string|null;created_at:string};
type Msg={message_id:string;body:string;kind:string;from_me:boolean;has_media:boolean;sent_at:string};
type Inbox={id:string;name:string;linked_number:string|null};
type Status={pairPhone?:string|null;status?:string;qr?:string|null;code?:string|null;phone?:string|null;syncing?:boolean;syncError?:boolean;error?:string};
const stages=["Nuevo","Contactado","Interesado","Caliente","Tibio","Frío","No responde","Seguimiento futuro","No interesado","Venta cerrada"];
const display=(p:string|null|undefined)=>(p||"").replace(/^\+?549(?=\d{10}$)/,"");
const title=(c:Chat)=>c.alias||c.name||display(c.phone)||"Contacto";
const time=(d:string|null)=>d?new Date(d).toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"}):"";
const actionClass="crm-compact-action inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground";
const button="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50";
async function request(action:string,body:Record<string,unknown>={}){
 const r=await fetch("/api/private-wa/session",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...body}),cache:"no-store"});
 if(!r.ok){const v=await r.json().catch(()=>({}));throw Error(v.error||"Operación no disponible");}return r;
}
function Media({message,chatId,phone,inboxId}:{message:Msg;chatId:string;phone:string;inboxId:string}){
 const [url,setUrl]=useState(""),[mime,setMime]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
 async function load(){setBusy(true);try{const res=await request("media",{inboxId,linkedNumber:phone,chatId,messageId:message.message_id});const blob=await res.blob();setMime(blob.type);setUrl(URL.createObjectURL(blob));}catch(e){toast.error(e instanceof Error?e.message:"Archivo no disponible");}finally{setBusy(false);}}
 if(!url)return <button onClick={()=>void load()} disabled={busy} className="rounded border border-current/30 px-2 py-1 text-xs">{busy?"Cargando…":message.kind==="ptt"||message.kind==="audio"?"Reproducir audio":"Abrir archivo"}</button>;
 if(mime.startsWith("image/"))return <img src={url} alt="Imagen del chat" className="max-h-64 max-w-full rounded-md object-contain"/>;
 if(mime.startsWith("audio/"))return <audio controls src={url} className="max-w-full w-56"/>;
 if(mime.startsWith("video/"))return <video controls src={url} className="max-w-full max-h-64"/>;
 return <a href={url} download="archivo-whatsapp" className="underline text-xs">Descargar archivo</a>;
}
function PrivateAudio({path}:{path:string}){
 const db=useMemo(()=>createClient(),[]);const [url,setUrl]=useState("");const [busy,setBusy]=useState(false);
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
 async function load(){setBusy(true);try{const {data,error}=await db.storage.from("private-wa-voice-notes").download(path);if(error||!data)throw Error();setUrl(URL.createObjectURL(data));}catch{toast.error("No se pudo cargar la nota de voz");}finally{setBusy(false);}}
 return url?<audio src={url} controls className="max-w-full w-56"/>:<button className="rounded border px-2 py-1 text-xs" disabled={busy} onClick={()=>void load()}>{busy?"Cargando…":"Reproducir nota de voz"}</button>;
}
export default function PrivateWhatsappPage(){
 const {accountId,user}=useAuth(),db=useMemo(()=>createClient(),[]);
 const [inboxes,setInboxes]=useState<Inbox[]>([]),[selectedInbox,setSelectedInbox]=useState(""),[loading,setLoading]=useState(true),[adding,setAdding]=useState(false),[renaming,setRenaming]=useState(false),[draft,setDraft]=useState(""),[saving,setSaving]=useState(false);
 const load=useCallback(async()=>{if(!accountId||!user?.id)return;const {data,error}=await db.from("private_wa_inboxes").select("id,name,linked_number").eq("account_id",accountId).eq("user_id",user.id).order("created_at").order("id");if(error){setLoading(false);return;}const rows=(data||[]) as Inbox[];setInboxes(rows);setSelectedInbox(id=>rows.some(i=>i.id===id)?id:rows[0]?.id||"");setLoading(false);},[db,accountId,user?.id]);
 useEffect(()=>{void load();const timer=setInterval(()=>{if(document.visibilityState==="visible")void load();},10000);return()=>clearInterval(timer);},[load]);
 const current=inboxes.find(i=>i.id===selectedInbox);
 async function saveName(){if(!accountId||!user?.id||!draft.trim()||saving)return;setSaving(true);try{
  if(adding){const {data,error}=await db.from("private_wa_inboxes").insert({account_id:accountId,user_id:user.id,name:draft.trim().slice(0,80)}).select("id,name,linked_number").single();if(error||!data)throw Error();setInboxes(v=>[...v,data as Inbox]);setSelectedInbox(data.id);}
  else if(current){const {error}=await db.from("private_wa_inboxes").update({name:draft.trim().slice(0,80)}).eq("id",current.id).eq("account_id",accountId).eq("user_id",user.id);if(error)throw error;setInboxes(v=>v.map(i=>i.id===current.id?{...i,name:draft.trim()}:i));}
  setAdding(false);setRenaming(false);setDraft("");void load();
 }catch{toast.error("No se pudo guardar la bandeja");}finally{setSaving(false);}}
 return <div className="flex h-full min-h-0 min-w-0 flex-col gap-1">
 <div className="flex shrink-0 items-center gap-1 rounded-md border border-border bg-card p-1.5">
 <LockKeyhole className="size-4 shrink-0 text-muted-foreground"/>
 <select aria-label="Elegir WhatsApp privado" value={selectedInbox} onChange={e=>{setSelectedInbox(e.target.value);setAdding(false);setRenaming(false);}} className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-xs font-semibold">
 {!inboxes.length&&<option value="">{loading?"Cargando…":"Sin bandejas"}</option>}
 {inboxes.map(i=><option key={i.id} value={i.id}>{i.name}{i.linked_number?" · "+display(i.linked_number):""}</option>)}
 </select>
 {current&&<button className={actionClass} aria-label="Editar nombre de bandeja" title="Editar nombre de bandeja" onClick={()=>{setDraft(current.name);setRenaming(v=>!v);setAdding(false);}}><Pencil className="size-4"/></button>}
 <button className={actionClass} aria-label="Agregar otro WhatsApp" title="Agregar otro WhatsApp" onClick={()=>{setDraft("WhatsApp "+(inboxes.length+1));setAdding(v=>!v);setRenaming(false);}}><Plus className="size-5"/></button>
 </div>
 {(adding||renaming)&&<form onSubmit={e=>{e.preventDefault();void saveName();}} className="flex shrink-0 gap-1 rounded border border-border bg-card p-2"><input autoFocus value={draft} maxLength={80} onChange={e=>setDraft(e.target.value)} placeholder="Nombre de la bandeja" className="min-w-0 flex-1 rounded border border-input bg-background px-2 text-sm"/><button className={button} disabled={saving||!draft.trim()}>{adding?"Agregar":"Guardar"}</button><button type="button" className={actionClass} aria-label="Cancelar" onClick={()=>{setAdding(false);setRenaming(false);}}><X className="size-4"/></button></form>}
 <div className="min-h-0 flex-1">{current?<PrivateInbox key={current.id} inbox={current} onLinked={load}/>:<p className="p-4 text-center text-sm text-muted-foreground">{loading?"Cargando bandejas…":"Agregá un WhatsApp privado con el botón +."}</p>}</div></div>;
}
function PrivateInbox({inbox,onLinked}:{inbox:Inbox;onLinked:()=>Promise<void>}){
 const {accountId,user}=useAuth();const db=useMemo(()=>createClient(),[]);
 const [status,setStatus]=useState<Status>({}),[linked,setLinked]=useState(inbox.linked_number||""),[chats,setChats]=useState<Chat[]>([]),[selected,setSelected]=useState(""),[messages,setMessages]=useState<Msg[]>([]);
 const [search,setSearch]=useState(""),[archived,setArchived]=useState(false),[linkOpen,setLinkOpen]=useState(false),[phone,setPhone]=useState(inbox.linked_number||""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[text,setText]=useState(""),[noteMode,setNoteMode]=useState(false),[note,setNote]=useState(""),[summaryOpen,setSummaryOpen]=useState(false),[notesOpen,setNotesOpen]=useState(false),[editing,setEditing]=useState(false),[alias,setAlias]=useState(""),[limit,setLimit]=useState(60),[now,setNow]=useState(Date.now()),[recording,setRecording]=useState(false),[recorded,setRecorded]=useState<Blob|null>(null),[recordUrl,setRecordUrl]=useState("");
 const [privateNotes,setPrivateNotes]=useState<PrivateNote[]>([]),[editingNote,setEditingNote]=useState<string|null>(null);
 const scroll=useRef<HTMLDivElement>(null),follow=useRef(true),scrollAnchor=useRef<{height:number;top:number}|null>(null),listScroll=useRef<HTMLDivElement>(null),listTop=useRef(0),fileInput=useRef<HTMLInputElement>(null),rec=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null);
 const currentChatRef=useRef("");currentChatRef.current=selected;
 const recordTarget=useRef<{chat:string;internal:boolean}|null>(null);
 const commandPending=useRef(false),polling=useRef(false),lastStatus=useRef(""),statusSeq=useRef(0),linkedRef=useRef(inbox.linked_number||"");
 const call=useCallback((action:string,body:Record<string,unknown>={})=>request(action,{...body,inboxId:inbox.id}),[inbox.id]);
 const active=chats.find(c=>c.chat_id===selected),connected=status.status==="connected"&&status.phone===linked;
 const scope=useMemo(()=>({account_id:accountId,user_id:user?.id,linked_number:linked}),[accountId,user?.id,linked]);
 const refreshStatus=useCallback(async()=>{if(commandPending.current||polling.current)return;polling.current=true;const ticket=++statusSeq.current;try{
  const r=await fetch("/api/private-wa/session?inboxId="+encodeURIComponent(inbox.id),{cache:"no-store"});const s=await r.json() as Status;
  if(ticket!==statusSeq.current||commandPending.current)return;
  if(r.ok){setStatus(s);if(s.pairPhone)setPhone(p=>p||s.pairPhone||"");if(s.status==="connected"){if(lastStatus.current!=="connected")setLinkOpen(false);if(s.phone&&linkedRef.current!==s.phone){linkedRef.current=s.phone;setLinked(s.phone);void onLinked();}}lastStatus.current=s.status||"";}else setStatus({error:s.error,status:"disconnected"});
 }catch{if(ticket===statusSeq.current&&!commandPending.current)setStatus({status:"disconnected",error:"Servicio temporalmente no disponible"});}finally{polling.current=false;}},[inbox.id,onLinked]);
 const loadChats=useCallback(async()=>{if(!accountId||!user?.id||!linked)return;const all:Chat[]=[];
 for(let i=0;i<10000;i+=500){const {data,error:e}=await db.from("private_wa_chats").select("chat_id,name,phone,alias,labels,wa_note,local_note,stage,stage_reviewed_at,archived,unread_count,last_message,last_message_at").match(scope).order("last_message_at",{ascending:false,nullsFirst:false}).order("chat_id").range(i,i+499);if(e)return;all.push(...((data||[]) as Chat[]));if(!data||data.length<500)break;}
 setChats(all);},[db,accountId,user?.id,linked,scope]);
 const loadMessages=useCallback(async()=>{if(!selected||!linked||!accountId||!user?.id)return;const {data,error:e}=await db.from("private_wa_messages").select("message_id,body,kind,from_me,has_media,sent_at").match({...scope,chat_id:selected}).order("sent_at",{ascending:false}).order("message_id",{ascending:false}).limit(limit);if(!e&&currentChatRef.current===selected)setMessages(((data||[]) as Msg[]).reverse());},[db,selected,linked,accountId,user?.id,scope,limit]);
 useEffect(()=>{void refreshStatus();const timer=setInterval(()=>{if(document.visibilityState==="visible")void refreshStatus();},2500);return()=>clearInterval(timer);},[refreshStatus]);
 useEffect(()=>{void loadChats();const id=setInterval(()=>{if(document.visibilityState==="visible"){void loadChats();setNow(Date.now());}},5000);return()=>clearInterval(id);},[loadChats]);
 const loadNotes=useCallback(async()=>{if(!selected||!accountId||!user?.id||!linked)return;const {data,error}=await db.from("private_wa_notes").select("id,body,audio_path,created_at").match({...scope,chat_id:selected}).order("created_at",{ascending:false});if(!error&&currentChatRef.current===selected)setPrivateNotes((data||[]) as PrivateNote[]);},[db,selected,accountId,user?.id,linked,scope]);
 useEffect(()=>{setPrivateNotes([]);void loadNotes();const id=setInterval(()=>{if(document.visibilityState==="visible")void loadNotes();},7000);return()=>clearInterval(id);},[loadNotes]);
 useEffect(()=>{let live=true;const fetchMessages=async()=>{if(!live)return;await loadMessages();};void fetchMessages();const id=setInterval(()=>{if(document.visibilityState==="visible")void fetchMessages();},3500);return()=>{live=false;clearInterval(id);};},[loadMessages]);
 useEffect(()=>{setSelected("");setMessages([]);setChats([]);},[linked]);
 useEffect(()=>{const onBack=()=>{setSelected("");setMessages([]);};window.addEventListener("popstate",onBack);return()=>window.removeEventListener("popstate",onBack);},[]);
 useEffect(()=>{if(!selected&&listScroll.current)listScroll.current.scrollTop=listTop.current;},[selected]);
 useLayoutEffect(()=>{const el=scroll.current;if(!el)return;const anchor=scrollAnchor.current;if(anchor){el.scrollTop=el.scrollHeight-anchor.height+anchor.top;scrollAnchor.current=null;}else if(follow.current)el.scrollTop=el.scrollHeight;},[messages]);
 useEffect(()=>{if(!recorded){setRecordUrl("");return;}const url=URL.createObjectURL(recorded);setRecordUrl(url);return()=>URL.revokeObjectURL(url);},[recorded]);
 useEffect(()=>()=>{stream.current?.getTracks().forEach(t=>t.stop());},[]);
 async function command(a:string){
 if(commandPending.current)return;commandPending.current=true;++statusSeq.current;setBusy(true);setError("");
 setStatus(prev=>({...prev,qr:null,code:null,error:undefined,status:a==="logout"?"disconnected":"starting"}));
 try{const res=await call(a,{phone:phone.replace(/\D/g,"")});const s=await res.json() as Status;setStatus(s);
  if(a==="logout"){setLinkOpen(false);lastStatus.current="disconnected";}
  if(s.phone&&s.status==="connected"){if(linkedRef.current!==s.phone){linkedRef.current=s.phone;setLinked(s.phone);void onLinked();}setLinkOpen(false);}
 }catch(e){setError(e instanceof Error?e.message:"Error");setStatus({status:"disconnected"});}
 finally{commandPending.current=false;setBusy(false);void refreshStatus();}
 }
 function open(c:Chat){if(recording||busy){toast.error("Terminá la operación actual antes de cambiar de chat");return;}recordTarget.current=null;setEditingNote(null);if(listScroll.current)listTop.current=listScroll.current.scrollTop;if(!selected)window.history.pushState({privateChat:true},"",window.location.href);setSelected(c.chat_id);setMessages([]);setLimit(60);setText("");setNote("");setNoteMode(false);setSummaryOpen(false);setNotesOpen(false);setEditing(false);setRecorded(null);follow.current=true;if(connected&&c.unread_count)void call("read",{linkedNumber:linked,chatId:c.chat_id}).then(loadChats).catch(()=>{});}
 function back(){if(recording||busy){toast.error("Terminá la operación actual");return;}if(window.history.state?.privateChat)window.history.back();else{setSelected("");setMessages([]);}}
 async function patch(values:Record<string,unknown>){if(!active)return false;const {error:e}=await db.from("private_wa_chats").update(values).match({...scope,chat_id:active.chat_id});if(e){toast.error("No se pudo guardar");return false;}setChats(a=>a.map(c=>c.chat_id===active.chat_id?{...c,...values}:c));return true;}
 async function saveInternal(blob?:Blob){
 if(!active||!accountId||!user?.id||busy)return;
 if(blob&&(!recordTarget.current?.internal||recordTarget.current.chat!==active.chat_id))return;
 const body=note.trim();if(!body&&!blob)return;setBusy(true);let uploaded:string|null=null;
 try{
  if(blob){if(blob.size>16*1024*1024)throw Error("Audio demasiado grande");const mime=blob.type.split(";")[0],ext=mime.split("/")[1]||"webm";uploaded=user.id+"/"+crypto.randomUUID()+"."+ext;const {error}=await db.storage.from("private-wa-voice-notes").upload(uploaded,blob,{contentType:mime});if(error)throw error;}
  const result=editingNote&&!blob?await db.from("private_wa_notes").update({body}).eq("id",editingNote).match({...scope,chat_id:active.chat_id}):await db.from("private_wa_notes").insert({...scope,chat_id:active.chat_id,body,audio_path:uploaded});
  if(result.error)throw result.error;
  setNote("");setEditingNote(null);setRecorded(null);recordTarget.current=null;setNotesOpen(true);toast.success("Nota guardada");void loadNotes();
 }catch{if(uploaded)await db.storage.from("private-wa-voice-notes").remove([uploaded]);toast.error("No se pudo guardar la nota");}finally{setBusy(false);}
 }
 async function send(blob?:Blob,name="audio.ogg"){if(!active||busy)return;
 if(noteMode){await saveInternal(blob);return;}
 if(blob===recorded&&(recordTarget.current?.internal||recordTarget.current?.chat!==active.chat_id)){toast.error("El audio pertenece a otra conversación o a una nota interna");return;}
 if(!connected)return;setBusy(true);try{
 const media=blob?await new Promise<{mime:string;data:string;name:string;voice:boolean}>((resolve,reject)=>{const reader=new FileReader();reader.onerror=reject;reader.onload=()=>resolve({mime:blob.type.split(";")[0],data:String(reader.result).split(",")[1],name,voice:blob===recorded});reader.readAsDataURL(blob);}):undefined;
 await call("send",{linkedNumber:linked,chatId:active.chat_id,text:text.trim(),media});setText("");setRecorded(null);follow.current=true;void loadMessages();void loadChats();
 }catch(e){toast.error(e instanceof Error?e.message:"No se pudo enviar");}finally{setBusy(false);}}
 async function startRecord(){if(!active)return;const target={chat:active.chat_id,internal:noteMode};recordTarget.current=target;try{const s=await navigator.mediaDevices.getUserMedia({audio:true});stream.current=s;const r=new MediaRecorder(s);rec.current=r;const parts:Blob[]=[];r.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};r.onstop=()=>{if(currentChatRef.current===target.chat&&recordTarget.current===target)setRecorded(new Blob(parts,{type:r.mimeType}));s.getTracks().forEach(t=>t.stop());setRecording(false);};r.start();setRecording(true);}catch{toast.error("No se pudo acceder al micrófono");}}
 const rows=chats.filter(c=>c.archived===archived&&[title(c),display(c.phone),...c.labels.map(l=>l.name)].join(" ").toLowerCase().includes(search.toLowerCase()));
 const due=active&&needsStageReview(active.stage,active.stage_reviewed_at,now);
 return <div className="crm-thread flex h-full min-h-0 min-w-0 overflow-hidden rounded-md border border-border bg-card">
 <aside className={(selected?"hidden lg:flex":"flex")+" w-full min-w-0 shrink-0 flex-col lg:w-[300px] lg:border-r border-border"}>
  <div className="flex items-center gap-2 border-b border-border p-2"><LockKeyhole className="size-4 text-muted-foreground"/><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{inbox.name}</p><p className="text-xs text-muted-foreground">{connected?"Conectado · "+display(linked):"Sin conexión"}{status.syncing?" · Sincronizando…":""}</p></div><button className={actionClass} title={connected?"Opciones de conexión y cerrar sesión":"Vincular WhatsApp"} aria-label={connected?"Opciones de conexión y cerrar sesión":"Vincular WhatsApp"} onClick={()=>setLinkOpen(v=>!v)}><Wifi className="size-4"/></button><button className={actionClass} disabled={!connected} title="Sincronizar novedades" onClick={()=>void call("sync",{linkedNumber:linked}).catch(()=>toast.error("No se pudo sincronizar"))}><RefreshCw className="size-4"/></button></div>
  {(!linked||linkOpen)&&<section className="space-y-2 border-b border-border p-3 text-xs">
  {connected?<><p className="font-semibold">WhatsApp conectado · {display(linked)}</p><button className={button} disabled={busy} onClick={()=>{if(confirm("¿Cerrar sesión? El historial, las etiquetas y las notas guardadas permanecerán en esta bandeja."))void command("logout");}}>Cerrar sesión</button></>:<>
   <p className="font-semibold">Vinculá WhatsApp común o Business</p>
   <p className="text-muted-foreground">Tus chats, mensajes, etiquetas y notas son privados dentro del CRM. Otros vendedores y administradores del CRM no pueden acceder. Los datos se guardan en el servidor de la empresa.</p>
   {linked&&<p className="text-muted-foreground">Volvé a vincular el número {display(linked)} para continuar en esta bandeja.</p>}
   {status.status==="starting"&&<p role="status">Preparando vinculación…</p>}
   {status.qr&&<img src={status.qr} alt="QR privado de vinculación" className="mx-auto w-48 rounded bg-white p-2"/>}
   {status.code&&status.pairPhone===phone.replace(/\D/g,"")&&<div className="rounded border border-border p-2 text-center"><p>Código para +{status.pairPhone}</p><p className="text-xl font-semibold tracking-widest">{status.code}</p></div>}
   <button className={button} disabled={busy} onClick={()=>void command("start")}>{status.qr?"Generar otro QR":"Generar QR"}</button>
   <div className="flex gap-1"><input className="min-w-0 flex-1 rounded border border-input bg-background px-2" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="Número internacional (549…)" inputMode="tel" readOnly={!!linked}/><button className={button} disabled={busy||!phone} onClick={()=>void command("pair")}>Generar código</button></div>
   <p className="text-muted-foreground">WhatsApp → Dispositivos vinculados → Vincular dispositivo. Para código, elegí vincular con número de teléfono.</p>
  </>}
  {(error||status.error)&&<p className="text-amber-600" role="alert">{error||status.error}</p>}
  </section>}
  {status.syncError&&<p className="px-2 py-1 text-xs text-amber-600">Sincronización incompleta; se reintentará automáticamente.</p>}
  <div className="flex items-center gap-1 border-b border-border p-2"><Search className="size-4 text-muted-foreground"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar nombre o teléfono" className="min-w-0 flex-1 bg-transparent text-xs outline-none"/><button className={button} onClick={()=>setArchived(v=>!v)}>{archived?"Bandeja":"Archivados"}</button></div>
  <div ref={listScroll} className="min-h-0 flex-1 overflow-y-auto">{!rows.length?<p className="p-4 text-center text-xs text-muted-foreground">{status.syncing?"Importando chats…":"Sin conversaciones"}</p>:rows.map(c=><button key={c.chat_id} onClick={()=>open(c)} className={"w-full border-b border-border px-3 py-2 text-left hover:bg-muted "+(selected===c.chat_id?"bg-primary/10":"")}><div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm font-semibold">{title(c)}</span><span className="text-[10px] text-muted-foreground">{time(c.last_message_at)}</span></div><div className="flex gap-2 text-xs text-muted-foreground"><span className="shrink-0">{display(c.phone)}</span><span className="min-w-0 flex-1 truncate">{c.last_message}</span>{c.unread_count>0&&<span className="font-semibold text-primary">{c.unread_count}</span>}</div><div className="mt-1 flex flex-wrap gap-1">{c.labels.map(l=><span key={l.id} className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px]"><span className="size-2 rounded-full" style={{background:l.color||"var(--primary)"}}/>{l.name}</span>)}<span className="rounded bg-muted px-1.5 text-[10px]">{c.stage}</span>{needsStageReview(c.stage,c.stage_reviewed_at,now)&&<span className="text-[10px] text-amber-600">Revisar estado</span>}</div></button>)}</div>
 </aside>
 {active?<section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"><header className="flex items-center gap-1 border-b border-border px-2 py-1"><button className={actionClass+" lg:hidden"} onClick={back} aria-label="Volver"><ArrowLeft className="size-4"/></button><span className="crm-header-name min-w-0 flex-1 truncate text-sm font-semibold" title={title(active)}>{title(active)}</span><button className={actionClass} onClick={()=>{setAlias(active.alias||active.name);setEditing(v=>!v);}} aria-label="Editar nombre"><Pencil className="size-3.5"/></button><span className="crm-header-phone shrink-0 text-xs text-muted-foreground">{display(active.phone)}</span><button className={actionClass} onClick={()=>void navigator.clipboard.writeText(display(active.phone)).then(()=>toast.success("Teléfono copiado"))} aria-label="Copiar teléfono"><Copy className="size-3.5"/></button><button className={actionClass} disabled={!connected} onClick={()=>void call("archive",{linkedNumber:linked,chatId:active.chat_id,archived:!active.archived}).then(()=>{void loadChats();back();}).catch(()=>toast.error("No se pudo archivar"))} title={active.archived?"Desarchivar":"Archivar"}><ChevronDown className="size-4"/></button></header>
 {editing&&<div className="flex gap-2 border-b p-2"><input value={alias} onChange={e=>setAlias(e.target.value)} className="min-w-0 flex-1 rounded border px-2 text-sm"/><button className={button} onClick={async()=>{if(await patch({alias:alias.trim()||null}))setEditing(false);}}>Guardar</button></div>}
 <div className="flex items-center gap-2 border-b border-border p-1.5 text-xs"><span>Etapa</span><select value={active.stage} onChange={e=>void patch({stage:e.target.value,stage_reviewed_at:new Date().toISOString()})} className="min-w-0 flex-1 rounded border bg-background p-1">{stages.map(s=><option key={s}>{s}</option>)}</select>{due&&<button className={button} onClick={()=>void patch({stage_reviewed_at:new Date().toISOString()})}><CalendarClock className="mr-1 inline size-3"/>Confirmar estado</button>}</div>
 <div className="flex items-center justify-between border-b border-border p-1.5 text-xs"><button onClick={()=>setSummaryOpen(v=>!v)} className="font-semibold">Resumen {summaryOpen?"▴":"▾"}</button><div className="flex items-center gap-3"><button onClick={()=>setNotesOpen(v=>!v)} className="font-semibold">Notas ({Number(!!active.wa_note)+Number(!!active.local_note)+privateNotes.length}) {notesOpen?"▴":"▾"}</button><button className={button} onClick={()=>{setNoteMode(true);setNote("");setEditingNote(null);}}>+ Nueva</button></div></div>
 {summaryOpen&&<div className="space-y-1 border-b border-border p-2 text-xs"><p>Teléfono: {display(active.phone)||"No disponible"}</p><p>Etiquetas: {active.labels.map(l=>l.name).join(", ")||"Sin etiquetas"}</p></div>}
 {notesOpen&&<div className="max-h-[24dvh] space-y-1 overflow-y-auto border-b border-border p-2 text-xs">{active.wa_note&&<p className="whitespace-pre-wrap"><b>WhatsApp Business:</b> {active.wa_note}</p>}{active.local_note&&<p className="whitespace-pre-wrap"><b>Nota privada:</b> {active.local_note}</p>}{privateNotes.map(n=><div key={n.id} className="rounded bg-muted/40 p-2"><div className="flex items-center justify-between"><span className="text-[10px] text-muted-foreground">{new Date(n.created_at).toLocaleString("es-AR")}</span>{!n.audio_path&&<button className={actionClass} onClick={()=>{setNoteMode(true);setNote(n.body);setEditingNote(n.id);}} aria-label="Editar nota"><Pencil className="size-3"/></button>}</div>{n.body&&<p className="whitespace-pre-wrap break-words">{n.body}</p>}{n.audio_path&&<PrivateAudio path={n.audio_path}/>}</div>)}{!active.wa_note&&!active.local_note&&!privateNotes.length&&<p>Sin notas.</p>}</div>}
 <div ref={scroll} onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}} className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain bg-muted/30 px-2 py-2">{messages.length>=limit&&<button className={button+" mx-auto block"} onClick={()=>{if(scroll.current)scrollAnchor.current={height:scroll.current.scrollHeight,top:scroll.current.scrollTop};setLimit(v=>v+60);}}>Cargar anteriores</button>}{messages.map(m=><div key={m.message_id} className={"flex "+(m.from_me?"justify-end":"justify-start")}><div className={"crm-message-bubble max-w-[85%] rounded-xl px-2 py-1.5 text-sm shadow-sm "+(m.from_me?"bg-primary text-primary-foreground":"border border-border bg-card text-foreground")}>{m.has_media&&<Media message={m} chatId={active.chat_id} phone={linked} inboxId={inbox.id}/>}<p className="whitespace-pre-wrap break-words">{m.body||(!m.has_media?m.kind:"")}</p><p className="text-right text-[10px] opacity-70">{time(m.sent_at)} {m.from_me&&<Check className="inline size-3"/>}</p></div></div>)}</div>
 <div className="crm-composer shrink-0 border-t border-border bg-card p-1.5"><div className="mb-1 flex gap-1 text-xs"><button className={"rounded px-2 py-1 "+(!noteMode?"bg-primary text-primary-foreground":"bg-muted")} disabled={recording||!!recorded||busy} onClick={()=>setNoteMode(false)}>Escribir mensaje</button><button className={"rounded px-2 py-1 "+(noteMode?"bg-amber-200 text-amber-950":"bg-muted")} disabled={recording||!!recorded||busy} onClick={()=>setNoteMode(true)}>Agregar nota</button></div>{recorded&&<div className="flex items-center gap-2"><audio controls src={recordUrl} className="min-w-0 flex-1"/><button onClick={()=>setRecorded(null)} aria-label="Descartar audio"><X className="size-4"/></button><button className={button} onClick={()=>void send(recorded,"audio.webm")}>{noteMode?"Guardar audio":"Enviar audio"}</button></div>}
 <div className="flex items-end gap-1"><textarea rows={1} value={noteMode?note:text} onChange={e=>{(noteMode?setNote:setText)(e.target.value);e.currentTarget.style.height="auto";e.currentTarget.style.height=Math.min(e.currentTarget.scrollHeight,120)+"px";}} placeholder={noteMode?"Escribí una nota privada":"Escribí un mensaje"} className="min-h-[36px] min-w-0 flex-1 resize-none rounded-xl border border-input bg-muted px-2 py-1.5 text-sm"/>{!noteMode&&<><input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf" hidden onChange={e=>{const f=e.target.files?.[0];if(f)void send(f,f.name);e.target.value="";}}/><button className={actionClass} disabled={!connected||busy||recording} onClick={()=>fileInput.current?.click()} aria-label="Adjuntar"><Paperclip className="size-4"/></button></>}<button className={actionClass+" rounded-full bg-muted"} disabled={(!noteMode&&!connected)||busy||!!recorded} onClick={()=>recording?rec.current?.stop():void startRecord()} aria-label={recording?"Detener grabación":"Grabar audio"}>{recording?<Square className="size-4"/>:<Mic className="size-4"/>}</button><button className="crm-send-action flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40" disabled={busy||recording||!!recorded||(noteMode?!note.trim():!connected||!text.trim())} onClick={()=>void send()} aria-label={noteMode?"Guardar nota":"Enviar"}><Send className="size-4"/></button></div>{noteMode&&<p className="mt-1 text-[10px] text-muted-foreground">Nota interna · No se envía al cliente.</p>}</div>
 </section>:<div className="hidden flex-1 items-center justify-center text-sm text-muted-foreground lg:flex">Seleccioná una conversación</div>}
 </div>;
}
