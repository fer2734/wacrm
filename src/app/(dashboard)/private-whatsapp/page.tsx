"use client";
import {names,MonthEdit,RegisterCallButton,MonthFilter,MonthTag,refKey,query,useMonths,matchesMonth,stageError} from "@/components/inbox/sales-month";
import {ChatOrder,compareDate} from "@/components/inbox/chat-order";
import {stageSaved} from "@/lib/inbox/stage-note";
import {useStageNote} from "@/components/inbox/stage-note-dialog";
import { AudioTranscription } from "@/components/inbox/audio-transcription";
import { FollowupSuggestion } from "@/components/inbox/followup-suggestion";

import { displayLocalPhone, localMobileToWhatsApp } from '@/lib/whatsapp/phone-utils';
import {botSummaryGroups,formatBotSummary} from "@/lib/inbox/bot-summary";
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {ArrowLeft,CalendarPlus,Check,ChevronDown,Copy,LockKeyhole,MessageCircle,LogOut,Mic,MoreVertical,ArrowRightLeft,Paperclip,Pencil,Plus,RefreshCw,Eraser,Trash2,ListFilter,Search,Send,Square,X} from "lucide-react";
import {toast} from "sonner";
import {Dialog,DialogContent,DialogHeader,DialogTitle} from "@/components/ui/dialog";
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from "@/components/ui/dropdown-menu";
import {createClient} from "@/lib/supabase/client";
import {useAuth} from "@/hooks/use-auth";
import {chatDay,chatTime,chatDateSeparator,fullChatDate,stageTone,messagePreview} from "@/lib/whatsapp-display";
import {ChatListContent,ChatListStage,CHAT_LIST_ROW_CLASS} from "@/components/inbox/chat-list-content";
import {mergePrivateMessageChanges} from "@/lib/private-wa/message-window";
import {PRIVATE_INTERNAL_KINDS_FILTER} from "@/lib/private-wa/internal-events";
import {useListAgenda,agendaPhone} from "@/lib/agenda/use-list-agenda";
import {NoteContent,formatNote} from "@/components/inbox/note-content";
import {useContactActivity} from "@/lib/inbox/contact-activity";
import {cacheGeneration} from "@/lib/inbox/persistent-cache";
import {navigationLive,invalidateNavigationCache,peekPrivateChatRead} from "@/lib/supabase/navigation-cache";
import {readSharedList,resetSharedLists} from "@/lib/supabase/shared-list-cache";
import {readTimeoutSignal} from "@/lib/supabase/read-timeout";
import {ChatAgenda as TaskEditor} from "@/components/agenda/chat-agenda";

type Chat={bot_state?:{status:string;vars?:Record<string,unknown>;reason?:string}|null;chat_id:string;name:string;phone:string|null;alias:string|null;labels:{id:string;name:string;color:string|null}[];wa_note:string|null;wa_note_created_at?:string|null;wa_note_modified_at?:string|null;local_note:string|null;stage:string;stage_confirmed:boolean;stage_reviewed_at:string;archived:boolean;unread_count:number;last_message:string|null;last_message_at:string|null};
type CRMNote={id:string;note_text:string;created_at:string};
type CRMMatch={chat_id:string;contact_id:string|null;editable?:boolean;conversation_id:string|null;stage_id:string|null;stage_name:string|null;stage_color:string|null;reviewed_at:string|null;pipeline_id:string|null;sales_info?:string|null;vars?:Record<string,unknown>;notes?:CRMNote[];stages?:{id:string;name:string;color:string}[]};
function crmInfo(m:CRMMatch){return m.sales_info??formatBotSummary(m.vars);}


const localStage=(c:Chat)=>c.stage_confirmed?c.stage:"Sin estado";
type PrivateNote={id:string;body:string;audio_path:string|null;created_at:string};
type Msg={message_id:string;body:string;kind:string;from_me:boolean;has_media:boolean;sent_at:string};
type Inbox={id:string;name:string;linked_number:string|null;history_cleared_at?:string|null;bot_enabled:boolean};
type Handoff={accountId:string;userId:string;inboxId:string;phone:string};
const handoffKey="wacrm:private-handoff";
const digitsOnly=(p:string|null|undefined)=>(p||"").replace(/\D/g,"");
const comparablePhone=(p:string|null|undefined)=>digitsOnly(p).replace(/^549(?=\d{10}$)/,"54");
type Status={source?:string;lastHealthAt?:string|null;requiresLink?:boolean;attempts?:number;diagnostic?:string|null;lastConnectedAt?:string|null;pairPhone?:string|null;status?:string;qr?:string|null;code?:string|null;phone?:string|null;syncing?:boolean;syncError?:boolean;historyLimited?:boolean;error?:string};
const stages=["Sin estado",...names];
const display=displayLocalPhone;
const title=(c:Chat)=>display(c.alias||c.name)||display(c.phone)||"Contacto";
const time=chatTime;
const actionClass="crm-compact-action inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground";
const button="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50";
async function request(action:string,body:Record<string,unknown>={}){
 const r=await fetch("/api/private-wa/session",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...body}),cache:"no-store"});
 if(!r.ok){const v=await r.json().catch(()=>({}));throw Error(v.error||"Operación no disponible");}return r;
}
// Render user text as React nodes, never as HTML; only web protocols are allowed.
function linkParts(body:string){
 const result:{text:string;href?:string}[]=[];
 const pattern=/(?<![\w@.-])(?:https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|ar|net|org|tech|app|io|co|dev|info|me|site|online|store|edu|gov|uy|cl|br)(?![a-z0-9-])(?:[/?#][^\s<>"']*)?)/gi;
 let cursor=0;
 for(const match of body.matchAll(pattern)){
  const start=match.index!;
  let value=match[0];
  const pairs=[["(",")"],["[","]"],["{","}"]];
  while(/[.,;:!?…]$/.test(value)||pairs.some(([open,close])=>value.endsWith(close)&&value.split(close).length>value.split(open).length))value=value.slice(0,-1);
  let href:string|undefined;
  try{const url=new URL(/^https?:\/\//i.test(value)?value:"https://"+value);if((url.protocol==="https:"||url.protocol==="http:")&&url.hostname)href=url.href;}catch{}
  if(!href)continue;
  if(start>cursor)result.push({text:body.slice(cursor,start)});
  result.push({text:value,href});cursor=start+value.length;
 }
 if(cursor<body.length)result.push({text:body.slice(cursor)});
 return result;
}
function MessageText({body}:{body:string}){
 return <p className="wa-selectable whitespace-pre-wrap [overflow-wrap:anywhere] leading-snug">{linkParts(body).map((part,i)=>part.href?<a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 underline underline-offset-2 dark:text-sky-300">{part.text}</a>:<span key={i}>{part.text}</span>)}</p>;
}

function PairingCode({code, phone}:{code:string;phone:string}){
 const field=useRef<HTMLInputElement>(null);
 const value=code.replace(/[\s-]/g,"");
 async function copy(){
  try{
   await navigator.clipboard.writeText(value);
  }catch{
   const input=field.current;
   if(!input||input.value!==value)return;
   input.focus();
   input.select();
   input.setSelectionRange(0,value.length);
   let copied=false;
   try{copied=document.execCommand("copy");}catch{}
   if(!copied){toast.info("Código seleccionado. Elegí Copiar en el menú del celular.");return;}
  }
  toast.success("Código copiado");
 }
 return <div className="space-y-2 rounded border border-border p-2 text-center">
  <label className="block">Código para {phone}
   <input ref={field} value={value} readOnly spellCheck={false} autoComplete="off" onFocus={e=>e.currentTarget.select()} className="wa-selectable mx-auto block w-full max-w-48 select-text rounded bg-transparent text-center font-mono text-xl font-semibold tracking-widest" />
  </label>
  <button type="button" className={button+" inline-flex min-h-11 items-center gap-2"} onClick={()=>void copy()}><Copy aria-hidden="true" className="size-4"/>Copiar código</button>
 </div>;
}

function previousDirection(item:{kind:string;m?:Msg}){return item.kind==="message"?item.m?.from_me:undefined;}
function Media({message,chatId,phone,inboxId}:{message:Msg;chatId:string;phone:string;inboxId:string}){
 const [url,setUrl]=useState(""),[mime,setMime]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
 async function load(){setBusy(true);try{const res=await request("media",{inboxId,linkedNumber:phone,chatId,messageId:message.message_id});const blob=await res.blob();setMime(blob.type);setUrl(URL.createObjectURL(blob));}catch(e){toast.error(e instanceof Error?e.message:"Archivo no disponible");}finally{setBusy(false);}}
 if(!url)return <div><button onClick={()=>void load()} disabled={busy} className="rounded border border-current/30 px-2 py-1 text-xs">{busy?"Cargando…":message.kind==="ptt"||message.kind==="audio"?"Reproducir audio":"Abrir archivo"}</button>{(message.kind==="ptt"||message.kind==="audio")&&<AudioTranscription key={message.message_id} sourceKey={JSON.stringify(["private",inboxId,phone,chatId,message.message_id])} load={async()=>{const res=await request("media",{inboxId,linkedNumber:phone,chatId,messageId:message.message_id});return res.blob();}}/>}</div>;
 if(mime.startsWith("image/"))return <img src={url} alt="Imagen del chat" className="max-h-64 max-w-full rounded-md object-contain"/>;
 if(mime.startsWith("audio/")||message.kind==="ptt"||message.kind==="audio")return <div><audio controls src={url} className="max-w-full w-56"/><AudioTranscription key={message.message_id} sourceKey={JSON.stringify(["private",inboxId,phone,chatId,message.message_id])} src={url}/></div>;
 if(mime.startsWith("video/"))return <video controls src={url} className="max-w-full max-h-64"/>;
 return <a href={url} download="archivo-whatsapp" className="underline text-xs">Descargar archivo</a>;
}
function PrivateAudio({path}:{path:string}){
 const db=useMemo(()=>createClient(),[]);const [url,setUrl]=useState("");const [busy,setBusy]=useState(false);
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
 async function load(){setBusy(true);try{const {data,error}=await db.storage.from("private-wa-voice-notes").download(path);if(error||!data)throw Error();setUrl(URL.createObjectURL(data));}catch{toast.error("No se pudo cargar la nota de voz");}finally{setBusy(false);}}
 return url?<div><audio src={url} controls className="max-w-full w-56"/><AudioTranscription key={path} sourceKey={"private-note:"+path} src={url}/></div>:<button className="rounded border px-2 py-1 text-xs" disabled={busy} onClick={()=>void load()}>{busy?"Cargando…":"Reproducir nota de voz"}</button>;
}
export default function PrivateWhatsappPage(){
 const {accountRole,profileLoading}=useAuth();
 if(profileLoading||!accountRole)return null;
 if(accountRole!=="agent")return <p className="p-6 text-sm text-muted-foreground">WhatsApp privado está disponible únicamente para asesores.</p>;
 return <PrivateWhatsappContent/>;
}
function PrivateWhatsappContent(){
 const {accountId,user}=useAuth(),db=useMemo(()=>createClient(),[]);
 const [inboxes,setInboxes]=useState<Inbox[]>([]),[selectedInbox,setSelectedInbox]=useState(""),[loading,setLoading]=useState(true),[adding,setAdding]=useState(false),[renaming,setRenaming]=useState(false),[draft,setDraft]=useState(""),[saving,setSaving]=useState(false);
 const [handoff,setHandoff]=useState<Handoff|null>(null);
 const [botSaving,setBotSaving]=useState(false);
 const inboxLoadVersion=useRef(0);
 const finishHandoff=useCallback(()=>{try{sessionStorage.removeItem(handoffKey);}catch{}setHandoff(null);},[]);
 const load=useCallback(async()=>{if(!accountId||!user?.id)return;const version=++inboxLoadVersion.current;const {data,error}=await db.from("private_wa_inboxes").select("id,name,linked_number,history_cleared_at,bot_enabled").eq("account_id",accountId).eq("user_id",user.id).order("created_at").order("id");if(version!==inboxLoadVersion.current)return;if(error){setLoading(false);return;}const rows=(data||[]) as Inbox[];setInboxes(rows);
 let target:Handoff|null=null;try{const raw=sessionStorage.getItem(handoffKey);if(raw){const v=JSON.parse(raw) as Handoff;if(v.accountId===accountId&&v.userId===user.id&&/^\d{10,15}$/.test(v.phone)&&rows.some(i=>i.id===v.inboxId&&i.linked_number))target=v;else sessionStorage.removeItem(handoffKey);}}catch{}
 if(target){setHandoff(target);setSelectedInbox(target.inboxId);}else setSelectedInbox(id=>rows.some(i=>i.id===id)?id:rows.find(i=>i.id===query("box"))?.id||rows[0]?.id||"");setLoading(false);},[db,accountId,user?.id]);
 useEffect(()=>{void load();const timer=setInterval(()=>{if(document.visibilityState==="visible")void load();},60000);return()=>clearInterval(timer);},[load]);
 useEffect(()=>{const changed=(event:Event)=>{const t=(event as CustomEvent).detail?.table;if(t==="private_wa_inboxes"||t==="*")void load();};window.addEventListener("wacrm:cache-change",changed);return()=>window.removeEventListener("wacrm:cache-change",changed);},[load]);
 const current=inboxes.find(i=>i.id===selectedInbox);
 async function toggleBot(){
  if(!current||botSaving)return;
  const id=current.id,enabled=!current.bot_enabled;
  setBotSaving(true);
  try{
   const result=await request("set-bot",{inboxId:id,enabled}).then(r=>r.json());
   if(result.enabled!==enabled)throw Error("No se confirmó el estado del bot.");
   inboxLoadVersion.current++;
   setInboxes(rows=>rows.map(i=>i.id===id?{...i,bot_enabled:result.enabled}:i));
   toast.success(enabled?"Bot activado para nuevos contactos.":"Bot desactivado. La atención queda a cargo del asesor.");
   void load();
  }catch(error){toast.error(error instanceof Error?error.message:"No se pudo cambiar el estado del bot.");void load();}
  finally{setBotSaving(false);}
 }
 const botControl=current&&<button type="button" role="switch" aria-label={"Bot de "+current.name} aria-checked={current.bot_enabled} disabled={botSaving} onClick={()=>void toggleBot()} title={current.bot_enabled?"Desactivar el bot y sus recordatorios de esta bandeja":"Activar el bot solo para nuevos contactos"} className={"inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold disabled:opacity-50 "+(current.bot_enabled?"border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400":"border-border bg-muted text-muted-foreground")}><span aria-hidden="true" className={"relative inline-flex h-3 w-5 items-center rounded-full "+(current.bot_enabled?"bg-emerald-600":"bg-muted-foreground/50")}><span className={"absolute size-2 rounded-full bg-white transition-transform "+(current.bot_enabled?"translate-x-2.5":"translate-x-0.5")}/></span>{botSaving?"Guardando…":current.bot_enabled?"Bot activo":"Bot apagado"}</button>;
 async function manageHistory(action:"clear-history"|"delete-inbox"){
  if(!current||saving)return;
  const deleting=action==="delete-inbox";
  if(deleting!==!current.linked_number)return;
  const prompt=deleting?'¿Eliminar esta bandeja sin número y sus datos privados? Esta acción no se puede deshacer.':
   '¿Borrar todos los mensajes y las notas privadas de '+current.name+'? Se conservará la vinculación, las etapas y las copias ya compartidas en el CRM. Los mensajes anteriores no volverán a importarse.';
  if(!confirm(prompt))return;setSaving(true);
  try{
   const result=await request(action,{inboxId:current.id,expectedLinkedNumber:current.linked_number,confirmed:true}).then(r=>r.json());
   resetSharedLists();
   if(deleting){finishHandoff();setInboxes(rows=>rows.filter(i=>i.id!==current.id));setSelectedInbox("");}
   else if(typeof result.cutoff==="string")setInboxes(rows=>rows.map(i=>i.id===current.id?{...i,history_cleared_at:result.cutoff}:i));
   await load();
   if(result.warning)toast.warning(result.warning);
   else toast.success(deleting?"Bandeja eliminada.":"Historial privado eliminado.");
  }catch(error){toast.error(error instanceof Error?error.message:"No se pudo eliminar.");}finally{setSaving(false);}
 }
 async function saveName(){if(!accountId||!user?.id||!draft.trim()||saving)return;setSaving(true);try{
  if(adding){const {data,error}=await db.from("private_wa_inboxes").insert({account_id:accountId,user_id:user.id,name:draft.trim().slice(0,80)}).select("id,name,linked_number,history_cleared_at,bot_enabled").single();if(error||!data)throw Error();setInboxes(v=>[...v,data as Inbox]);setSelectedInbox(data.id);}
  else if(current){const {error}=await db.from("private_wa_inboxes").update({name:draft.trim().slice(0,80)}).eq("id",current.id).eq("account_id",accountId).eq("user_id",user.id);if(error)throw error;setInboxes(v=>v.map(i=>i.id===current.id?{...i,name:draft.trim()}:i));}
  setAdding(false);setRenaming(false);setDraft("");void load();
 }catch{toast.error("No se pudo guardar la bandeja");}finally{setSaving(false);}}
 const accountSelector=(<select aria-label="Elegir WhatsApp privado" value={selectedInbox} onChange={e=>{finishHandoff();setSelectedInbox(e.target.value);setAdding(false);setRenaming(false);}} className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-xs font-semibold">
 {!inboxes.length&&<option value="">{loading?"Cargando…":"Sin bandejas"}</option>}
 {inboxes.map(i=><option key={i.id} value={i.id}>{i.name}{i.linked_number?" · "+display(i.linked_number):""}</option>)}
 </select>);
 const accountActions=<>{current&&<button className={actionClass} aria-label="Editar nombre de bandeja" title="Editar nombre de bandeja" onClick={()=>{setDraft(current.name);setRenaming(v=>!v);setAdding(false);}}><Pencil className="size-4"/></button>}
 {current&&<button className={actionClass} disabled={saving} aria-label={current.linked_number?"Borrar historial privado":"Eliminar bandeja sin número"} title={current.linked_number?"Borrar historial privado":"Eliminar bandeja sin número"} onClick={()=>void manageHistory(current.linked_number?"clear-history":"delete-inbox")}>{current.linked_number?<Eraser className="size-4" />:<Trash2 className="size-4"/>}</button>}
 <button className={actionClass} aria-label="Agregar otro WhatsApp" title="Agregar otro WhatsApp" onClick={()=>{setDraft("WhatsApp "+(inboxes.length+1));setAdding(v=>!v);setRenaming(false);}}><Plus className="size-5"/></button></>;
 return <div className="wa-private flex h-full min-h-0 min-w-0 flex-col gap-0">
 <div className={(current?"hidden lg:flex":"flex")+" shrink-0 items-center gap-1 border-b border-border bg-card p-1.5"}><MessageCircle className="size-5 shrink-0 text-primary" aria-label="Cuenta de WhatsApp"/>{accountSelector}{accountActions}</div>
 {(adding||renaming)&&<form onSubmit={e=>{e.preventDefault();void saveName();}} className="flex shrink-0 gap-1 rounded border border-border bg-card p-2"><input autoFocus value={draft} maxLength={80} onChange={e=>setDraft(e.target.value)} placeholder="Nombre de la bandeja" className="min-w-0 flex-1 rounded border border-input bg-background px-2 text-sm"/><button className={button} disabled={saving||!draft.trim()}>{adding?"Agregar":"Guardar"}</button><button type="button" className={actionClass} aria-label="Cancelar" onClick={()=>{setAdding(false);setRenaming(false);}}><X className="size-4"/></button></form>}
 <div className="min-h-0 flex-1">{current?<PrivateInbox key={current.id+":"+(current.history_cleared_at||"")} inbox={current} onLinked={load} handoffPhone={handoff?.inboxId===current.id?handoff.phone:""} onHandoffHandled={finishHandoff} accountSelector={accountSelector} accountActions={accountActions} botControl={botControl}/>:<p className="p-4 text-center text-sm text-muted-foreground">{loading?"Cargando bandejas…":"Agregá un WhatsApp privado con el botón +."}</p>}</div></div>;
}
function PrivateInbox({inbox,onLinked,handoffPhone,onHandoffHandled,accountSelector,accountActions,botControl}:{inbox:Inbox;onLinked:()=>Promise<void>;handoffPhone:string;onHandoffHandled:()=>void;accountSelector:ReactNode;accountActions:ReactNode;botControl:ReactNode}){
 const [chatsReady,setChatsReady]=useState(false);
 const {accountId,user,canManageMembers}=useAuth();const db=useMemo(()=>createClient(),[]);
 const [newChatOpen,setNewChatOpen]=useState(false),[newPhone,setNewPhone]=useState(""),[newText,setNewText]=useState(""),[newSending,setNewSending]=useState(false);
 const [chatLoadError,setChatLoadError]=useState(false),[messageLoadError,setMessageLoadError]=useState(false);
 const loadedMessageWindow=useRef("");
 const chatLoadingRef=useRef(false),messageLoadingRef=useRef<{key:string;controller:AbortController}|null>(null);
 const [status,setStatus]=useState<Status>({}),[linked,setLinked]=useState(inbox.linked_number||""),[chats,setChats]=useState<Chat[]>([]),[selected,setSelected]=useState(""),[messages,setMessages]=useState<Msg[]>([]);
 const [search,setSearch]=useState(""),[archived,setArchived]=useState(false),[linkOpen,setLinkOpen]=useState(false),[phone,setPhone]=useState(inbox.linked_number||""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[text,setText]=useState(""),[noteMode,setNoteMode]=useState(false),[note,setNote]=useState(""),[summaryOpen,setSummaryOpen]=useState(false),[notesOpen,setNotesOpen]=useState(false),[editing,setEditing]=useState(false),[alias,setAlias]=useState(""),[limit,setLimit]=useState(60),[now,setNow]=useState(Date.now()),[recording,setRecording]=useState(false),[recorded,setRecorded]=useState<Blob|null>(null),[recordUrl,setRecordUrl]=useState("");
 const [agendaContact,setAgendaContact]=useState<{id:string|null;name:string;phone:string|null}|null>(null);
 const [crmMatches,setCrmMatches]=useState<Record<string,CRMMatch>>({}),[crmDetail,setCrmDetail]=useState<CRMMatch|null>(null),[crmNoteDraft,setCrmNoteDraft]=useState<{id?:string;text:string}|null>(null),[crmInfoDraft,setCrmInfoDraft]=useState<string|null>(null),[crmSaving,setCrmSaving]=useState(false);
 const [crmMatchesReady,setCrmMatchesReady]=useState(false);
 const crmMatchesRequest=useRef(0);
 const crmMatchesRunning=useRef(false),legacyMatchesCache=useRef<{scope:string;at:number;rows:CRMMatch[]}|null>(null);
 // Own pending agenda is already loaded in one query below. Only team
 // supervisors need the cross-assignee activity fallback.
 const contactActivity=useContactActivity(Object.values(crmMatches).map(m=>m.conversation_id||""),accountId&&user?.id?accountId+":"+user.id:"",canManageMembers);
 const ownAgenda=useListAgenda(accountId,user?.id);

 const [transferTargets,setTransferTargets]=useState<{user_id:string;full_name:string|null}[]>([]),[targetAdvisor,setTargetAdvisor]=useState(""),[transferBusy,setTransferBusy]=useState(false),[transferChat,setTransferChat]=useState<Chat|null>(null),[transferLoading,setTransferLoading]=useState(false),[transferError,setTransferError]=useState(false),[transferPermission,setTransferPermission]=useState<string|null>(null);
 const [shareHistory,setShareHistory]=useState<boolean|null>(null);
 const canTransfer=!!user?.id&&(canManageMembers||transferPermission===accountId+":"+user.id);
 const [menuChat,setMenuChat]=useState<Chat|null>(null),[menuDetail,setMenuDetail]=useState<CRMMatch|null>(null),[menuLoading,setMenuLoading]=useState(false),[recordSeconds,setRecordSeconds]=useState(0);
 const pressTimer=useRef<ReturnType<typeof setTimeout>|null>(null),pressOrigin=useRef({x:0,y:0}),pressConsumed=useRef(false);
 const clearPress=()=>{if(pressTimer.current)clearTimeout(pressTimer.current);pressTimer.current=null;};
 useEffect(()=>()=>{if(pressTimer.current)clearTimeout(pressTimer.current);},[]);
 useEffect(()=>{if(!recording)return;const started=Date.now();setRecordSeconds(0);const id=setInterval(()=>{const seconds=Math.floor((Date.now()-started)/1000);setRecordSeconds(seconds);if(seconds>=300&&rec.current?.state==="recording")rec.current.stop();},250);return()=>clearInterval(id);},[recording]);
 const [privateNotes,setPrivateNotes]=useState<PrivateNote[]>([]),[editingNote,setEditingNote]=useState<string|null>(null);
 const scroll=useRef<HTMLDivElement>(null),follow=useRef(true),scrollAnchor=useRef<{height:number;top:number}|null>(null),listScroll=useRef<HTMLDivElement>(null),listTop=useRef(0),fileInput=useRef<HTMLInputElement>(null),rec=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null);
 const {ask,dialog}=useStageNote(selected);
 const {ask:askMenu,dialog:menuNoteDialog}=useStageNote(menuChat?.chat_id||"");
 const currentChatRef=useRef("");currentChatRef.current=selected;
 const recordTarget=useRef<{chat:string;internal:boolean}|null>(null);
 const commandPending=useRef(false),polling=useRef(false),lastStatus=useRef(""),statusSeq=useRef(0),qrSeenAt=useRef(0),linkedRef=useRef(inbox.linked_number||"");
 const call=useCallback((action:string,body:Record<string,unknown>={})=>request(action,{...body,inboxId:inbox.id}),[inbox.id]);
 const active=chats.find(c=>c.chat_id===selected),connected=status.status==="connected"&&status.phone===linked;
 const recovering=["starting","reconnecting","binding"].includes(status.status||"");
 const needsLink=!!status.requiresLink||["pairing","requires_link","paused"].includes(status.status||"")||(!linked&&status.status==="not_connected");
 const unverified=status.status==="unverified"||!status.status||(!connected&&!recovering&&!needsLink);
 const connectionLabel=connected?"Conectado":status.status==="binding"?"Verificando":recovering?"Reconectando":status.status==="pairing"?"Vinculación":status.status==="paused"?"Sesión cerrada":needsLink?"Vincular":"Comprobando";
 const connectionColor=unverified?"text-muted-foreground border-border bg-muted/50":connected?"text-emerald-700 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10":recovering||status.status==="pairing"?"text-amber-700 dark:text-amber-400 border-amber-500/30 bg-amber-500/10":"text-red-700 dark:text-red-400 border-red-500/30 bg-red-500/10";
 const match=active?crmMatches[active.chat_id]:undefined;
 const detail=crmDetail?.chat_id===selected?crmDetail:null;
 const scope=useMemo(()=>({account_id:accountId,user_id:user?.id,linked_number:linked}),[accountId,user?.id,linked]);
 const refreshStatus=useCallback(async()=>{if(commandPending.current||polling.current)return;polling.current=true;const ticket=++statusSeq.current;try{
  const r=await fetch("/api/private-wa/session?inboxId="+encodeURIComponent(inbox.id),{cache:"no-store",signal:readTimeoutSignal(15000)});const s=await r.json() as Status;
  if(ticket!==statusSeq.current||commandPending.current)return;
  if(r.ok){if(s.source==="gateway"&&s.qr)qrSeenAt.current=Date.now();
   if(s.status==="unverified"){setStatus(prev=>prev.qr&&Date.now()-qrSeenAt.current<20000?{...prev,error:"Verificando el QR con el servidor…"}:s);}else{setStatus(s);if(!s.qr)qrSeenAt.current=0;}
   if(s.pairPhone)setPhone(p=>p||s.pairPhone||"");if(s.status==="connected"){if(lastStatus.current!=="connected")setLinkOpen(false);if(s.phone&&linkedRef.current!==s.phone){linkedRef.current=s.phone;setLinked(s.phone);void onLinked();}}lastStatus.current=s.status||"";}else setStatus(prev=>prev.qr&&Date.now()-qrSeenAt.current<20000?{...prev,error:"Verificando el QR con el servidor…"}:{lastHealthAt:prev.lastHealthAt,status:"unverified",error:s.error});
 }catch{if(ticket===statusSeq.current&&!commandPending.current)setStatus(prev=>prev.qr&&Date.now()-qrSeenAt.current<20000?{...prev,error:"Verificando el QR con el servidor…"}:{lastHealthAt:prev.lastHealthAt,status:"unverified",error:"No se pudo comprobar el estado. La sesión no se ha cerrado."});}finally{polling.current=false;}},[inbox.id,onLinked]);
 const loadChats=useCallback(async()=>{if(!accountId||!user?.id||!linked||chatLoadingRef.current)return;chatLoadingRef.current=true;const generation=cacheGeneration();try{
 const authorized=()=>{const q=db.from("private_wa_chats").select("chat_id,name,phone,alias,labels,wa_note,wa_note_created_at,wa_note_modified_at,local_note,stage,stage_confirmed,stage_reviewed_at,archived,unread_count,last_message,last_message_at,bot_state").match(scope);return inbox.history_cleared_at?q.gt("last_message_at",inbox.history_cleared_at):q;};
 const all=await readSharedList<Chat>({table:"private_wa_chats",key:inbox.id+":"+linked+":"+(inbox.history_cleared_at||""),identity:accountId+":"+user.id,linked,id:r=>r.chat_id,sort:(a,b)=>(b.last_message_at||"").localeCompare(a.last_message_at||"")||a.chat_id.localeCompare(b.chat_id),
 full:async()=>{const result:Chat[]=[];const size=500;for(let offset=0;;offset+=size){const {data,error}=await authorized().order("last_message_at",{ascending:false,nullsFirst:false}).order("chat_id").range(offset,offset+size-1);if(error)throw error;result.push(...((data??[]) as Chat[]));if(!data||data.length<size)break;}return result;},
 delta:async ids=>{const {data,error}=await authorized().in("chat_id",ids);if(error)throw error;return (data??[]) as Chat[];}
 });
 if(generation!==cacheGeneration()||linkedRef.current!==linked)return;
 setChats(old=>JSON.stringify(old)===JSON.stringify(all)?old:all);setChatsReady(true);setChatLoadError(false);
 }catch{setChatLoadError(true);}finally{chatLoadingRef.current=false;}},[db,accountId,user?.id,linked,scope,inbox.id,inbox.history_cleared_at]);
 const loadCrmMatches=useCallback(async()=>{if(!linked||!accountId||!user?.id||crmMatchesRunning.current)return;crmMatchesRunning.current=true;const ticket=++crmMatchesRequest.current;const scopeKey=accountId+":"+user.id+":"+inbox.id+":"+linked;try{const cache=legacyMatchesCache.current;const canonical=await db.rpc("private_wa_crm_stage_matches",{p_inbox:inbox.id});if(ticket!==crmMatchesRequest.current)return;if(canonical.error||!Array.isArray(canonical.data)){setCrmMatchesReady(false);return;}const update=(legacy:CRMMatch[])=>{const list=[...legacy,...canonical.data] as CRMMatch[];const next=Object.fromEntries(list.map(m=>[m.chat_id,m]));setCrmMatches(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);setCrmMatchesReady(true);};update(cache?.scope===scopeKey?cache.rows:[]);if(canManageMembers&&(!cache||cache.scope!==scopeKey||Date.now()-cache.at>120000)){const legacy=await db.rpc("private_wa_crm_matches",{p_inbox:inbox.id,p_chat:null});if(ticket===crmMatchesRequest.current&&!legacy.error&&Array.isArray(legacy.data)){const rows=(legacy.data as CRMMatch[]).filter(m=>!m.conversation_id||!m.stage_id);legacyMatchesCache.current={scope:scopeKey,at:Date.now(),rows};update(rows);}}}catch{if(ticket===crmMatchesRequest.current)setCrmMatchesReady(false);}finally{crmMatchesRunning.current=false;}},[db,linked,accountId,user?.id,inbox.id,canManageMembers]);
 const loadCrmDetail=useCallback(async()=>{if(!selected||!linked)return;const id=selected;const {data,error}=await db.rpc("private_wa_crm_matches",{p_inbox:inbox.id,p_chat:id});if(!error&&currentChatRef.current===id){const next=(data as CRMMatch[]|null)?.[0]??null;setCrmDetail(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);}},[db,selected,linked,inbox.id]);
 useEffect(()=>{if(!chatsReady)return;void loadCrmMatches();const refresh=()=>{if(document.visibilityState==="visible")void loadCrmMatches();};const timer=setInterval(refresh,120000);window.addEventListener("wacrm:sales-stage-changed",refresh);window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);return()=>{clearInterval(timer);window.removeEventListener("wacrm:sales-stage-changed",refresh);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};},[loadCrmMatches,chatsReady]);
 useEffect(()=>{setCrmNoteDraft(null);setCrmInfoDraft(null);void loadCrmDetail();const refresh=()=>{if(document.visibilityState==="visible")void loadCrmDetail();};const timer=setInterval(refresh,120000);window.addEventListener("wacrm:contact-notes-changed",refresh);window.addEventListener("wacrm:sales-info-changed",refresh);window.addEventListener("wacrm:sales-stage-changed",refresh);return()=>{clearInterval(timer);window.removeEventListener("wacrm:contact-notes-changed",refresh);window.removeEventListener("wacrm:sales-info-changed",refresh);window.removeEventListener("wacrm:sales-stage-changed",refresh);};},[loadCrmDetail]);
 useEffect(()=>{if(!menuChat)return;let live=true;setMenuDetail(null);setMenuLoading(true);void db.rpc("private_wa_crm_matches",{p_inbox:inbox.id,p_chat:menuChat.chat_id}).then(({data,error})=>{if(live){setMenuDetail(!error?(data as CRMMatch[]|null)?.[0]??null:null);setMenuLoading(false);if(error)toast.error("No se pudo comprobar el estado CRM");}});return()=>{live=false;};},[db,inbox.id,menuChat]);
 useEffect(()=>{if(!accountId||!user?.id)return;let live=true;const identity=accountId+":"+user.id;if(!canManageMembers)void db.rpc("can_transfer_own_crm").then(({data,error})=>{if(live)setTransferPermission(!error&&data===true?identity:null);});return()=>{live=false;};},[accountId,user?.id,canManageMembers,db]);
 useEffect(()=>{if(!transferChat||!accountId||!user?.id||!canTransfer)return;let live=true;setTransferLoading(true);setTransferError(false);setTargetAdvisor("");setTransferTargets([]);void (async()=>{try{const {data,error}=await db.from("profiles").select("user_id,full_name").eq("account_id",accountId).eq("account_role","agent").neq("user_id",user.id).order("full_name");if(error)throw error;if(live)setTransferTargets(data??[]);}catch{if(live)setTransferError(true);}finally{if(live)setTransferLoading(false);}})();return()=>{live=false;};},[transferChat,accountId,user?.id,canTransfer,db]);
 function openTransfer(chat:Chat){if(!canTransfer||transferBusy||!/^\d{10,15}$/.test(digitsOnly(chat.phone)))return;setMenuChat(null);setShareHistory(null);setTargetAdvisor("");setTransferTargets([]);setTransferError(false);setTransferLoading(true);setTransferChat(chat);}
 async function transferContact(){if(!transferChat||!canTransfer||!targetAdvisor||shareHistory===null||transferBusy||transferLoading||!transferTargets.some(p=>p.user_id===targetAdvisor))return;setTransferBusy(true);try{const {error}=await db.rpc("transfer_private_wa_contact_with_history",{p_inbox:inbox.id,p_chat:transferChat.chat_id,p_target_user_id:targetAdvisor,p_share_history:shareHistory});if(error)throw error;setTransferChat(null);toast.success(shareHistory?"Contacto derivado con historial":"Contacto derivado sin historial");window.dispatchEvent(new Event("wacrm:sales-stage-changed"));void loadChats();void loadCrmMatches();void loadCrmDetail();}catch(e){const message=typeof e==="object"&&e!==null&&"message" in e?String(e.message):"";toast.error(message.startsWith("El contacto")||message.startsWith("Hay contactos")?message:"No se pudo derivar el contacto");}finally{setTransferBusy(false);}}
 async function menuStage(value:string){if(!menuChat||crmSaving||menuLoading||!crmMatchesReady||crmMatches[menuChat.chat_id]?.editable===false)return;const chosenStage=menuDetail?.stages?.find(s=>s.id===value)?.name??value;const reason=await askMenu(chosenStage);if(reason===null)return;setCrmSaving(true);try{
 if(menuDetail){const result=reason?await db.rpc("valle_stage_note",{p_stage:value,p_note:reason,p_conversation:menuDetail.conversation_id,p_contact:menuDetail.contact_id}):menuDetail.conversation_id?await db.rpc("set_conversation_stage",{p_conversation_id:menuDetail.conversation_id,p_stage_id:value}):await db.rpc("sales_followup_standalone_stage",{p_contact:menuDetail.contact_id,p_stage:value});if(result.error)throw result.error;window.dispatchEvent(new Event("wacrm:sales-stage-changed"));}
 else {if(crmMatches[menuChat.chat_id])throw Error("CRM no disponible");const {error}=reason?await db.rpc("valle_private_stage_note",{p_account:accountId,p_linked:linked,p_chat:menuChat.chat_id,p_stage:value,p_note:reason}):await db.from("private_wa_chats").update({stage:value,stage_confirmed:value!=="Sin estado",stage_reviewed_at:new Date().toISOString()}).match({...scope,chat_id:menuChat.chat_id});if(error)throw error;}
 await Promise.all([loadChats(),loadCrmMatches(),loadCrmDetail()]);setMenuChat(null);stageSaved(chosenStage,"Estado guardado");
 }catch(e){toast.error(stageError(e));}finally{setCrmSaving(false);}}
 const loadMessages=useCallback(async()=>{if(!selected||!linked||!accountId||!user?.id)return;
 const key=JSON.stringify([accountId,user.id,linked,selected,limit]);
 if(messageLoadingRef.current?.key===key)return;
 messageLoadingRef.current?.controller.abort();
 const request={key,controller:new AbortController()};messageLoadingRef.current=request;const generation=cacheGeneration();
 try{
  // Read the recent authorized message window once, rather than hashing it
  // then issuing a second request for changed rows on each five-second poll.
  const {data,error}=await db.from("private_wa_messages").select("message_id,body,kind,from_me,has_media,sent_at").match({...scope,chat_id:selected}).not("kind","in",PRIVATE_INTERNAL_KINDS_FILTER).order("sent_at",{ascending:false}).order("message_id",{ascending:false}).limit(limit).abortSignal(request.controller.signal);
  if(error)throw error;
  const next=((data??[]) as Msg[]).reverse();
  if(!request.controller.signal.aborted&&currentChatRef.current===selected&&linkedRef.current===linked&&generation===cacheGeneration()){loadedMessageWindow.current=key;setMessages(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);setMessageLoadError(false);}
 }catch{if(!request.controller.signal.aborted&&currentChatRef.current===selected)setMessageLoadError(true);}finally{if(messageLoadingRef.current===request)messageLoadingRef.current=null;}},[db,selected,linked,accountId,user?.id,scope,limit]);
 useEffect(()=>{void refreshStatus();const check=()=>{if(document.visibilityState==="visible")void refreshStatus();};const timer=setInterval(check,(!connected&&(!linked||linkOpen||needsLink||recovering))?2500:15000);document.addEventListener("visibilitychange",check);return()=>{clearInterval(timer);document.removeEventListener("visibilitychange",check);};},[refreshStatus,connected,linked,linkOpen,needsLink,recovering]);
 useEffect(()=>{void loadChats();let tick=0;const id=setInterval(()=>{if(document.visibilityState==="visible"){setNow(Date.now());if(!navigationLive()||++tick%8===0)void loadChats();}},15000);return()=>clearInterval(id);},[loadChats]);
 const loadNotes=useCallback(async()=>{if(!selected||!accountId||!user?.id||!linked)return;const {data,error}=await db.from("private_wa_notes").select("id,body,audio_path,created_at").match({...scope,chat_id:selected}).order("created_at",{ascending:false});if(!error&&currentChatRef.current===selected){const next=(data||[]) as PrivateNote[];setPrivateNotes(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);}},[db,selected,accountId,user?.id,linked,scope]);
 useEffect(()=>{void loadNotes();const id=setInterval(()=>{if(document.visibilityState==="visible")void loadNotes();},120000);return()=>clearInterval(id);},[loadNotes]);
 useEffect(()=>{let live=true;const fetchMessages=async()=>{if(!live)return;await loadMessages();};void fetchMessages();let tick=0;const id=setInterval(()=>{if(document.visibilityState==="visible"&&(!navigationLive()||++tick%12===0)){if(navigationLive())invalidateNavigationCache("private_wa_messages",{chatId:selected,linkedNumber:linked});void fetchMessages();}},15000);return()=>{live=false;messageLoadingRef.current?.controller.abort();messageLoadingRef.current=null;clearInterval(id);};},[loadMessages,selected,linked]);
 useEffect(()=>{
 let disposed=false;const versions=new Map<string,number>();let chatRefresh:ReturnType<typeof setTimeout>|undefined,messageRefresh:ReturnType<typeof setTimeout>|undefined,crmRefresh:ReturnType<typeof setTimeout>|undefined;
 const queueChats=()=>{if(disposed||chatRefresh)return;chatRefresh=setTimeout(()=>{chatRefresh=undefined;if(chatLoadingRef.current){queueChats();return;}void loadChats();},500);};
 const changedMessageIds=new Set<string>();let fullMessageRefresh=false;
 const queueMessages=(messageId?:string)=>{
  if(disposed||!selected)return;
  if(messageId)changedMessageIds.add(messageId);else fullMessageRefresh=true;
  if(messageRefresh)return;
  messageRefresh=setTimeout(async()=>{
   messageRefresh=undefined;
   if(disposed)return;
   if(messageLoadingRef.current){queueMessages(changedMessageIds.values().next().value);return;}
   const key=JSON.stringify([accountId,user?.id,linked,selected,limit]);
   const ids=[...changedMessageIds];changedMessageIds.clear();
   const full=fullMessageRefresh;fullMessageRefresh=false;
   if(full||!navigationLive()||loadedMessageWindow.current!==key||!ids.length||ids.length>100){void loadMessages();return;}
   // Broadcasts carry only identity. Re-read changed rows under RLS, not the whole chat.
   const activeChat=selected;
   const request={key:"delta:"+key,controller:new AbortController()};messageLoadingRef.current=request;
   const generation=cacheGeneration();
   try{
    const {data,error}=await db.from("private_wa_messages").select("message_id,body,kind,from_me,has_media,sent_at").match({...scope,chat_id:activeChat}).in("message_id",ids).not("kind","in",PRIVATE_INTERNAL_KINDS_FILTER).abortSignal(request.controller.signal);
    if(error)throw error;
    if(!disposed&&!request.controller.signal.aborted&&currentChatRef.current===activeChat&&linkedRef.current===linked&&generation===cacheGeneration()){
     setMessages(old=>mergePrivateMessageChanges(old,ids,(data??[]) as Msg[],limit));
    }
   }catch{if(!disposed&&!request.controller.signal.aborted)queueMessages();}
   finally{if(messageLoadingRef.current===request)messageLoadingRef.current=null;}
  },500);
 };
 const queueCrm=()=>{if(disposed||crmRefresh)return;crmRefresh=setTimeout(()=>{crmRefresh=undefined;if(crmMatchesRunning.current){queueCrm();return;}void loadCrmMatches();void loadCrmDetail();},2500);};
 const changed=(event:Event)=>{
  const c=(event as CustomEvent).detail,t=c?.table;
  if(c?.linkedNumber&&c.linkedNumber!==linked)return;
  if(t==="*"||t==="private_wa_inboxes"){queueChats();queueMessages();void loadNotes();queueCrm();return;}
  if(t==="private_wa_chats"){
   if(c.op==="DELETE"&&c.chatId){const id=String(c.chatId);setChats(prev=>prev.filter(row=>row.chat_id!==id));if(currentChatRef.current===id){setSelected("");setMessages([]);}}
   // The bridge has already marked dirty IDs. A single IN query can fetch
   // many changed chats, rather than opening a request per message callback.
   queueChats();
  }
  if(t==="private_wa_messages"&&(!c.chatId||c.chatId===currentChatRef.current)){
   if(c.op==="DELETE"&&c.messageId)setMessages(old=>old.filter(row=>row.message_id!==c.messageId));
   queueMessages(c.chatId===selected&&typeof c.messageId==="string"&&c.messageId?c.messageId:undefined);
  }
  if(t==="private_wa_notes"&&(!c.chatId||c.chatId===currentChatRef.current)){
   if(!c.rowId||!c.chatId)void loadNotes();
   else{const chat=String(c.chatId),id=String(c.rowId),key="note:"+id,v=(versions.get(key)??0)+1;versions.set(key,v);
    if(c.op==="DELETE")setPrivateNotes(old=>old.filter(row=>row.id!==id));
    else void(async()=>{try{const {data,error}=await db.from("private_wa_notes").select("id,body,audio_path,created_at").match({...scope,chat_id:chat}).eq("id",id).maybeSingle();if(disposed||versions.get(key)!==v||currentChatRef.current!==chat||linkedRef.current!==linked)return;if(error)throw error;setPrivateNotes(old=>{const next=old.filter(row=>row.id!==id);if(data)next.push(data as PrivateNote);return next.sort((a,b)=>b.created_at.localeCompare(a.created_at));});}catch{if(!disposed&&currentChatRef.current===chat)void loadNotes();}})();
   }
  }
  if(["contacts","conversations","deals","contact_stage_history","contact_notes","flow_runs"].includes(t)||(t==="conversation_row"&&c.structural))queueCrm();
 };
 window.addEventListener("wacrm:cache-change",changed);
 return()=>{disposed=true;if(chatRefresh)clearTimeout(chatRefresh);if(messageRefresh)clearTimeout(messageRefresh);if(crmRefresh)clearTimeout(crmRefresh);window.removeEventListener("wacrm:cache-change",changed);};
 },[db,scope,accountId,user?.id,selected,linked,chatsReady,limit,loadChats,loadMessages,loadNotes,loadCrmMatches,loadCrmDetail]);
 useEffect(()=>{setSelected("");setMessages([]);setPrivateNotes([]);setCrmDetail(null);setChats([]);setChatsReady(false);setCrmMatches({});setCrmMatchesReady(false);},[linked]);
 useEffect(()=>{const onBack=()=>{setSelected("");setMessages([]);};window.addEventListener("popstate",onBack);return()=>window.removeEventListener("popstate",onBack);},[]);
 useEffect(()=>{if(!selected&&listScroll.current)listScroll.current.scrollTop=listTop.current;},[selected]);
 useLayoutEffect(()=>{const el=scroll.current;if(!el)return;const anchor=scrollAnchor.current;if(anchor){el.scrollTop=el.scrollHeight-anchor.height+anchor.top;scrollAnchor.current=null;}else if(follow.current)el.scrollTop=el.scrollHeight;},[messages,privateNotes,crmDetail?.notes]);
 useEffect(()=>{if(!recorded){setRecordUrl("");return;}const url=URL.createObjectURL(recorded);setRecordUrl(url);return()=>URL.revokeObjectURL(url);},[recorded]);
 useEffect(()=>()=>{stream.current?.getTracks().forEach(t=>t.stop());},[]);
 async function command(a:string){
 if(commandPending.current)return;commandPending.current=true;++statusSeq.current;setBusy(true);setError("");
 qrSeenAt.current=0;setStatus(prev=>({...prev,qr:null,code:null,error:undefined,status:"starting"}));
 try{const res=await call(a,{phone:localMobileToWhatsApp(phone)||phone.replace(/\D/g,"")});const s=await res.json() as Status;if(s.qr)qrSeenAt.current=Date.now();setStatus(s);
  if(a==="logout"){setLinkOpen(false);lastStatus.current="disconnected";}
  if(s.phone&&s.status==="connected"){if(linkedRef.current!==s.phone){linkedRef.current=s.phone;setLinked(s.phone);void onLinked();}setLinkOpen(false);}
 }catch(e){setError(e instanceof Error?e.message:"Error");setStatus(prev=>({lastHealthAt:prev.lastHealthAt,status:"unverified"}));}
 finally{commandPending.current=false;setBusy(false);void refreshStatus();}
 }
 async function startNewChat(){
  if(!connected||newSending||busy||recording)return;
  const digits=localMobileToWhatsApp(newPhone);
  if(!/^\d{10,15}$/.test(digits)||!newText.trim()){toast.error("Ingresá un teléfono válido y un mensaje.");return;}
  setNewSending(true);
  try{const res=await call("new-chat",{linkedNumber:linked,phone:digits,text:newText.trim()});const result=await res.json() as {chatId:string;syncPending?:boolean};
   setNewChatOpen(false);setNewPhone("");setNewText("");setArchived(false);setSearch("");setStageFilter("");
   toast.success(result.syncPending?"Mensaje enviado. El chat se sincronizará automáticamente.":"Mensaje enviado desde "+inbox.name);
   await loadChats();
   if(!result.syncPending&&result.chatId){const {data}=await db.from("private_wa_chats").select("chat_id,name,phone,alias,labels,wa_note,wa_note_created_at,wa_note_modified_at,local_note,stage,stage_confirmed,stage_reviewed_at,archived,unread_count,last_message,last_message_at,bot_state").match({...scope,chat_id:result.chatId}).maybeSingle();if(data){const chat=data as Chat;setChats(old=>old.some(c=>c.chat_id===chat.chat_id)?old:[chat,...old]);open(chat);}}
  }catch(e){toast.error(e instanceof Error?e.message:"No se pudo iniciar la conversación");}finally{setNewSending(false);}
 }
 function open(c:Chat){window.getSelection()?.removeAllRanges();if(recording||busy){toast.error("Terminá la operación actual antes de cambiar de chat");return;}recordTarget.current=null;setEditingNote(null);if(listScroll.current)listTop.current=listScroll.current.scrollTop;if(!selected)window.history.pushState({privateChat:true},"",window.location.href);const cachedMessages=accountId&&user?.id?peekPrivateChatRead<Msg[]>("private_wa_messages",accountId,user.id,linked,c.chat_id,inbox.id):undefined;const cachedNotes=accountId&&user?.id?peekPrivateChatRead<PrivateNote[]>("private_wa_notes",accountId,user.id,linked,c.chat_id,inbox.id):undefined;const cachedDetail=accountId&&user?.id?peekPrivateChatRead<CRMMatch[]>("rpc_private_wa_crm_matches",accountId,user.id,linked,c.chat_id,inbox.id):undefined;setSelected(c.chat_id);setMessages(cachedMessages?.slice().reverse()??[]);setPrivateNotes(cachedNotes??[]);setCrmDetail(cachedDetail?.[0]??null);setMessageLoadError(false);setLimit(60);setText("");setNote("");setNoteMode(false);setSummaryOpen(false);setNotesOpen(false);setEditing(false);setRecorded(null);follow.current=true;if(connected&&c.unread_count)void call("read",{linkedNumber:linked,chatId:c.chat_id}).then(loadChats).catch(()=>{});}
 useEffect(()=>{
  if(!handoffPhone||!chatsReady||busy||recording||newSending)return;
  const exact=chats.filter(c=>digitsOnly(c.phone)===handoffPhone||c.chat_id===handoffPhone+"@c.us");
  const equivalent=chats.filter(c=>comparablePhone(c.phone)===comparablePhone(handoffPhone));
  const existing=exact.length===1?exact[0]:exact.length===0&&equivalent.length===1?equivalent[0]:undefined;
  if(existing){setArchived(existing.archived);setSearch("");setStageFilter("");open(existing);onHandoffHandled();return;}
  if(exact.length>1||equivalent.length>1){setStageFilter("");setSearch(display(handoffPhone));toast.error("Hay más de un chat con ese número. Elegí el correcto.");onHandoffHandled();return;}
  setNewPhone(handoffPhone.length>10&&display(handoffPhone)===handoffPhone?'+'+handoffPhone:display(handoffPhone));setNewText("");setNewChatOpen(true);onHandoffHandled();
 });
 function back(){window.getSelection()?.removeAllRanges();if(recording||busy){toast.error("Terminá la operación actual");return;}if(window.history.state?.privateChat)window.history.back();else{setSelected("");setMessages([]);}}
 async function patch(values:Record<string,unknown>){if(!active)return false;const {error:e}=await db.from("private_wa_chats").update(values).match({...scope,chat_id:active.chat_id});if(e){toast.error(stageError(e));return false;}setChats(a=>a.map(c=>c.chat_id===active.chat_id?{...c,...values}:c));return true;}
 async function changeStage(value:string){
 if(!active||crmSaving||!crmMatchesReady||match?.editable===false)return;
 const chosenStage=detail?.stages?.find(s=>s.id===value)?.name??value;const reason=await ask(chosenStage);if(reason===null)return;
 if(!match&&reason){setCrmSaving(true);try{const {error}=await db.rpc("valle_private_stage_note",{p_account:accountId,p_linked:linked,p_chat:active.chat_id,p_stage:value,p_note:reason});if(error)throw error;await Promise.all([loadChats(),loadNotes()]);toast.success("Etapa y nota guardadas");}catch(e){toast.error(stageError(e));}finally{setCrmSaving(false);}return;}
 if(!match){if(await patch({stage:value,stage_confirmed:value!=="Sin estado",stage_reviewed_at:new Date().toISOString()}))stageSaved(chosenStage);return;}
 if(!detail||!value)return;setCrmSaving(true);
 try{const result=reason?await db.rpc("valle_stage_note",{p_stage:value,p_note:reason,p_conversation:detail.conversation_id,p_contact:detail.contact_id}):detail.conversation_id?await db.rpc("set_conversation_stage",{p_conversation_id:detail.conversation_id,p_stage_id:value}):await db.rpc("sales_followup_standalone_stage",{p_contact:detail.contact_id,p_stage:value});if(result.error)throw result.error;await Promise.all([loadCrmMatches(),loadCrmDetail()]);window.dispatchEvent(new Event("wacrm:sales-stage-changed"));stageSaved(chosenStage,"Estado CRM guardado");}catch(e){toast.error(stageError(e));}finally{setCrmSaving(false);}
 }
 async function saveCrm(kind:"info"|"note"){
 if(!detail||crmSaving)return;const value=kind==="info"?crmInfoDraft:crmNoteDraft?.text;if(value==null||(kind==="note"&&!value.trim()))return;setCrmSaving(true);
 try{const {error}=await db.rpc("sales_followup_edit",{p_contact:detail.contact_id,p_kind:kind,p_text:value,p_note:kind==="note"?crmNoteDraft?.id??null:null});if(error)throw error;setCrmNoteDraft(null);setCrmInfoDraft(null);await loadCrmDetail();window.dispatchEvent(new Event(kind==="note"?"wacrm:contact-notes-changed":"wacrm:sales-info-changed"));toast.success("Guardado en CRM Valle");}catch{toast.error("No se pudo guardar en CRM Valle");}finally{setCrmSaving(false);}
 }
 async function saveInternal(blob?:Blob){
 if(!active||!accountId||!user?.id||busy)return;
 if(blob&&(!recordTarget.current?.internal||recordTarget.current.chat!==active.chat_id))return;
 const body=note.trim();if(!body&&!blob)return;setBusy(true);let uploaded:string|null=null;
 try{
  if(blob){if(blob.size>16*1024*1024)throw Error("Audio demasiado grande");const mime=blob.type.split(";")[0],ext=mime.split("/")[1]||"webm";uploaded=user.id+"/"+crypto.randomUUID()+"."+ext;const {error}=await db.storage.from("private-wa-voice-notes").upload(uploaded,blob,{contentType:mime});if(error)throw error;}
  const result=editingNote&&!blob?await db.from("private_wa_notes").update({body}).eq("id",editingNote).match({...scope,chat_id:active.chat_id}):await db.from("private_wa_notes").insert({...scope,chat_id:active.chat_id,body,audio_path:uploaded});
  if(result.error)throw result.error;
  setNote("");setEditingNote(null);setRecorded(null);recordTarget.current=null;follow.current=true;toast.success("Nota guardada");void loadNotes();
 }catch{if(uploaded)await db.storage.from("private-wa-voice-notes").remove([uploaded]);toast.error("No se pudo guardar la nota");}finally{setBusy(false);}
 }
 async function send(blob?:Blob,name="audio.ogg"){if(!active||busy)return;
 if(noteMode){await saveInternal(blob);return;}
 if(blob===recorded&&(recordTarget.current?.internal||recordTarget.current?.chat!==active.chat_id)){toast.error("El audio pertenece a otra conversación o a una nota interna");return;}
 if(!connected)return;setBusy(true);try{
 const media=blob?await new Promise<{mime:string;data:string;name:string;voice:boolean}>((resolve,reject)=>{const reader=new FileReader();reader.onerror=reject;reader.onload=()=>resolve({mime:blob.type.split(";")[0],data:String(reader.result).split(",")[1],name,voice:blob===recorded});reader.readAsDataURL(blob);}):undefined;
 await call("send",{linkedNumber:linked,chatId:active.chat_id,text:text.trim(),media});setText("");setRecorded(null);follow.current=true;invalidateNavigationCache("private_wa_messages",{chatId:active.chat_id,linkedNumber:linked});void loadMessages();void loadChats();
 }catch(e){toast.error(e instanceof Error?e.message:"No se pudo enviar");}finally{setBusy(false);}}
 async function startRecord(){if(!active)return;const target={chat:active.chat_id,internal:noteMode};recordTarget.current=target;try{const s=await navigator.mediaDevices.getUserMedia({audio:true});stream.current=s;const r=new MediaRecorder(s);rec.current=r;const parts:Blob[]=[];r.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};r.onstop=()=>{if(currentChatRef.current===target.chat&&recordTarget.current===target)setRecorded(new Blob(parts,{type:r.mimeType}));s.getTracks().forEach(t=>t.stop());setRecording(false);};r.start();setRecording(true);}catch{toast.error("No se pudo acceder al micrófono");}}
 const [stageFilter,setStageFilter]=useState("");
 const monthMap=useMonths();
 const [month,setMonth]=useState("all");
 const monthKey=(c:Chat)=>refKey(crmMatches[c.chat_id]?.contact_id,linked,c.chat_id);
 const once=useRef(false);
 useEffect(()=>{
 if(!chatsReady||once.current||query("box")!==inbox.id||query("matrix")!=="1")return;
 once.current=true;setStageFilter(query("stage"));setMonth(query("month","all"));setOrder(query("order","stage-"));setSearch(query("q"));
 const target=chats.find(c=>c.chat_id===query("chat"));if(target)open(target);
 },[chatsReady,chats,inbox.id]);
 const effectiveStage=(c:Chat)=>crmMatches[c.chat_id]?(crmMatches[c.chat_id].stage_name||"Sin estado"):localStage(c);
 const stageOptions=Array.from(new Set([...stages,...Object.values(crmMatches).flatMap(m=>[m.stage_name,...(m.stages||[]).map(s=>s.name)].filter((name):name is string=>!!name)),...chats.map(effectiveStage),...(stageFilter?[stageFilter]:[])]));
 const [order,setOrder]=useState("");
 const [first,setFirst]=useState<Record<string,string>>({});
 const byFirst=order.startsWith("first");
 useEffect(()=>{let live=true;if(byFirst&&linked&&accountId&&user?.id)void db.rpc("valle_private_first",{p_account:accountId,p_linked:linked}).then(({data,error})=>{if(!live)return;if(error){toast.error("No se pudo obtener el primer mensaje");setOrder("");}else setFirst(data||{});});return()=>{live=false};},[byFirst,linked,accountId,user?.id,db,chats]);
 const rows=chats.filter(c=>matchesMonth(month,monthMap[monthKey(c)])&&(!stageFilter||effectiveStage(c)===stageFilter)&&c.archived===archived&&[title(c),display(c.phone),...c.labels.map(l=>l.name)].join(" ").toLowerCase().includes(search.toLowerCase()));
 const followupDate=(c:Chat)=>{const match=crmMatches[c.chat_id],phone=agendaPhone(c.phone);const times=[contactActivity[match?.conversation_id||""]?.next_followup_at,match?.contact_id?ownAgenda.contacts[match.contact_id]:null,phone?ownAgenda.phones[phone]:null].filter((v):v is string=>!!v);return times.sort((a,b)=>Date.parse(a)-Date.parse(b))[0]??null;};
 const stageDate=(c:Chat)=>{const m=crmMatches[c.chat_id];return m?(m.stage_id?m.reviewed_at:null):(c.stage_confirmed&&c.stage!=="Sin estado"?c.stage_reviewed_at:null);};
 if(order)rows.sort((a,b)=>compareDate(order,byFirst?first[a.chat_id]:stageDate(a),byFirst?first[b.chat_id]:stageDate(b)));
 const schedule=(c:Chat)=>setAgendaContact({id:crmMatches[c.chat_id]?.contact_id??null,name:title(c),phone:c.phone});
 const currentStage=active?(match?match.stage_name||"Sin estado":localStage(active)):"Sin estado";
 const timeline=[...messages.map(m=>({kind:"message" as const,date:m.sent_at,m})),...privateNotes.map(n=>({kind:"private" as const,date:n.created_at,n})),...(detail?.notes??[]).map(n=>({kind:"crm" as const,date:n.created_at,n}))].sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
 return <div className="crm-thread wa-private-thread flex h-full min-h-0 min-w-0 overflow-hidden bg-card">{dialog}
 <TaskEditor open={!!agendaContact} onOpenChange={v=>{if(!v)setAgendaContact(null)}} contact={agendaContact}/>
 <Dialog open={newChatOpen} onOpenChange={v=>{if(!newSending)setNewChatOpen(v);}}><DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md"><DialogHeader><DialogTitle>Nueva conversación</DialogTitle></DialogHeader><form className="space-y-3" onSubmit={e=>{e.preventDefault();void startNewChat();}}><p className="text-xs text-muted-foreground">Enviar desde {inbox.name} · {display(linked)}</p><label className="block space-y-1 text-sm">Número de WhatsApp<input autoFocus type="tel" inputMode="tel" placeholder="Ej. 2984123456" value={newPhone} onChange={e=>setNewPhone(e.target.value)} className="w-full rounded-md border border-input bg-background p-2" required disabled={newSending}/></label><p className="text-xs text-muted-foreground">Ingresá código de área y número, sin 0 ni 15. Para otros países, usá el código internacional con +.</p><label className="block space-y-1 text-sm">Primer mensaje<textarea value={newText} onChange={e=>setNewText(e.target.value)} className="w-full min-h-24 rounded-md border border-input bg-background p-2" maxLength={20000} required disabled={newSending} placeholder="Escribí tu mensaje…"/></label><button type="submit" disabled={!connected||newSending||!newText.trim()||newPhone.replace(/\D/g,"").length<10} className="flex w-full items-center justify-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50"><Send className="size-4"/>{newSending?"Enviando…":"Enviar e iniciar chat"}</button></form></DialogContent></Dialog>
 <aside className={(selected?"hidden lg:flex":"flex")+" w-full min-w-0 shrink-0 flex-col lg:w-[300px] lg:border-r border-border"}>
  <div className="flex min-w-0 shrink-0 items-center gap-1.5 border-b border-border px-2 py-1"><div className="flex min-w-0 flex-1 items-center gap-1 lg:hidden">{accountSelector}</div><span className="hidden min-w-0 flex-1 lg:block text-xs font-medium">Estado de conexión</span><button className={"inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-semibold "+connectionColor} title={status.lastHealthAt?"Última comprobación del servidor: "+new Date(status.lastHealthAt).toLocaleTimeString("es-AR")+(status.source==="monitor"?" · Monitor independiente":""):"Ver estado y opciones de conexión"} aria-label={"Estado de conexión: "+connectionLabel} onClick={()=>setLinkOpen(v=>!v)}><span aria-hidden="true" className={"size-2 rounded-full bg-current "+(recovering||unverified?"animate-pulse":"")}/>{connectionLabel}</button>{botControl}<div className="hidden items-center gap-0.5 lg:flex">{connected&&<button className={actionClass} aria-label="Cerrar sesión de esta cuenta" title="Cerrar sesión de esta cuenta" disabled={busy} onClick={()=>{if(confirm("¿Cerrar sesión de esta cuenta? Se conservará el historial."))void command("logout");}}><LogOut className="size-4"/></button>}<button className={actionClass} disabled={!connected} title="Recuperar historial disponible" aria-label="Recuperar historial disponible" onClick={()=>void call("sync",{linkedNumber:linked,backfill:true}).then(()=>toast.success("Importación del historial solicitada.")).catch(()=>toast.error("No se pudo sincronizar"))}><RefreshCw className="size-4"/></button></div></div>
  {(!linked||linkOpen||needsLink)&&<section className="space-y-2 border-b border-border p-3 text-xs">
  {connected?<><p className="font-semibold">WhatsApp conectado · {display(linked)}</p>{status.lastHealthAt&&<p className="text-muted-foreground">Última comprobación automática del servidor: {new Date(status.lastHealthAt).toLocaleTimeString("es-AR")}</p>}<button className={button} disabled={busy} onClick={()=>{if(confirm("¿Cerrar sesión? El historial, las etiquetas y las notas guardadas permanecerán en esta bandeja."))void command("logout");}}>Cerrar sesión</button></>:linked&&!needsLink?<><p className="font-semibold">{recovering?"Recuperación automática":"Comprobando estado de la conexión"}</p><p className="text-muted-foreground">{recovering?"El servidor intenta recuperar la sesión. No hace falta mantener esta pantalla abierta.":"No se pudo confirmar el estado actual. Esto no implica que WhatsApp se haya desconectado."}</p>{status.lastHealthAt&&<p className="text-muted-foreground">Última comprobación saludable: {new Date(status.lastHealthAt).toLocaleTimeString("es-AR")}</p>}<button className={button} disabled={busy} onClick={()=>void refreshStatus()}>Comprobar nuevamente</button></>:<>
   <p className="font-semibold">Vinculá WhatsApp común o Business</p>
   <p className="text-muted-foreground">Tus chats, mensajes, etiquetas y notas son privados dentro del CRM. Otros vendedores y administradores del CRM no pueden acceder. Los datos se guardan en el servidor de la empresa.</p>
   {linked&&needsLink&&!recovering&&<p className="text-muted-foreground">Vinculá el número {display(linked)} si WhatsApp requiere autenticar el dispositivo.</p>}
   {recovering&&<p className="text-amber-700 dark:text-amber-400" role="status">{status.status==="binding"?"WhatsApp autenticado. Verificando conexión con el CRM.":"Reconexión automática desde el servidor. No hace falta mantener esta pantalla abierta."}{status.attempts?" · Intento "+status.attempts:""}</p>}
   {status.diagnostic&&recovering&&<p className="text-muted-foreground">Diagnóstico: {status.diagnostic==="profile_locked"?"perfil ocupado":status.diagnostic==="timeout"?"tiempo de espera agotado":status.diagnostic==="navigation"?"conexión con WhatsApp Web":status.diagnostic==="browser_closed"?"navegador interrumpido":status.diagnostic==="browser_launch"?"inicio del navegador":"inicialización del servicio"}</p>}
   {status.status==="starting"&&!linked&&<p role="status">Preparando vinculación…</p>}
   {status.qr&&<div className="space-y-1 text-center"><img src={status.qr} alt="QR privado de vinculación" className="mx-auto w-48 rounded bg-white p-2"/><p className="text-muted-foreground">Escaneá el QR desde Dispositivos vinculados. Se actualiza automáticamente.</p></div>}
   {status.status==="pairing"&&!status.qr&&!status.code&&<p role="status">Esperando el código de vinculación…</p>}
   {status.code&&display(status.pairPhone)===display(phone)&&<PairingCode code={status.code} phone={display(status.pairPhone)}/>}
   <button className={button} disabled={busy} onClick={()=>void (status.qr?refreshStatus():command("start"))}>{status.qr?"Actualizar QR vigente":"Generar QR"}</button>
   <div className="flex gap-1"><input className="min-w-0 flex-1 rounded border border-input bg-background px-2" value={display(phone)} onChange={e=>setPhone(e.target.value)} placeholder="Ej. 2984123456" inputMode="tel" readOnly={!!linked}/><button className={button} disabled={busy||!phone} onClick={()=>void command("pair")}>Generar código</button></div>
   <p className="text-muted-foreground">WhatsApp → Dispositivos vinculados → Vincular dispositivo. Para código, elegí vincular con número de teléfono.</p>
  </>}
  {(error||status.error)&&<p className="text-amber-600" role="alert">{error||status.error}</p>}
  </section>}
  {chatLoadError&&<p role="alert" className="px-2 py-1 text-xs text-amber-600">No se pudo actualizar la lista. Se conservan los datos anteriores. <button className="underline" onClick={()=>void loadChats()}>Reintentar</button></p>}
  {status.historyLimited&&<p role="status" className="px-2 py-1 text-xs text-amber-600">El historial disponible puede superar el límite de importación. Se conservan los mensajes ya guardados.</p>}
  {status.syncError&&<p className="px-2 py-1 text-xs text-amber-600">Sincronización incompleta; se reintentará automáticamente.</p>}
  {handoffPhone&&!chatsReady&&<p role="status" className="px-2 py-1 text-xs text-muted-foreground">Buscando el cliente en tu WhatsApp privado…</p>}
  <div className="flex shrink-0 items-center gap-0.5 border-b border-border px-2 py-1"><button type="button" className="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-md bg-primary px-1.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50" disabled={!connected||busy||recording||newSending} onClick={()=>setNewChatOpen(true)}><MessageCircle className="size-4"/> <span className="lg:hidden">Nuevo chat</span><span className="hidden lg:inline">Nueva conversación</span></button><div className="flex shrink-0 items-center gap-0.5 lg:hidden">{accountActions}{connected&&<button className={actionClass} aria-label="Cerrar sesión de esta cuenta" title="Cerrar sesión de esta cuenta" disabled={busy} onClick={()=>{if(confirm("¿Cerrar sesión de esta cuenta? Se conservará el historial."))void command("logout");}}><LogOut className="size-4"/></button>}<button className={actionClass} disabled={!connected} title="Recuperar historial disponible" aria-label="Recuperar historial disponible" onClick={()=>void call("sync",{linkedNumber:linked,backfill:true}).then(()=>toast.success("Importación del historial solicitada.")).catch(()=>toast.error("No se pudo sincronizar"))}><RefreshCw className="size-4"/></button></div></div>
  <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1"><Search className="size-4 text-muted-foreground"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar nombre o teléfono" className="min-w-0 flex-1 bg-transparent text-xs outline-none"/>{search&&<button type="button" aria-label="Limpiar búsqueda" className={actionClass} onClick={()=>setSearch("")}><X className="size-4"/></button>}<button className="shrink-0 rounded-md border border-border px-2 py-1.5 lg:py-0.5 text-xs font-medium hover:bg-muted" onClick={()=>{setArchived(v=>!v);}}>{archived?"Bandeja":"Archivados"}</button></div>
  <div className="flex min-w-0 shrink-0 items-center gap-1 border-b border-border px-2 py-1"><ListFilter className={"size-4 shrink-0 "+(stageFilter?"text-primary":"text-muted-foreground")} aria-hidden="true"/><select aria-label="Filtrar por etapa" title="Etapa comercial" value={stageFilter} onChange={e=>{setStageFilter(e.target.value);listScroll.current?.scrollTo({top:0});}} className="h-8 lg:h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground"><option value="">Todas las etapas</option>{stageOptions.map(stage=><option key={stage} value={stage}>{stage}</option>)}</select>{stageFilter&&<button type="button" title="Limpiar filtro de etapa" aria-label="Limpiar filtro de etapa" onClick={()=>setStageFilter("")} className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground"><X className="size-4"/></button>}<MonthFilter value={month} change={setMonth} values={monthMap}/><ChatOrder value={order} change={v=>{setOrder(v);listScroll.current?.scrollTo({top:0});}}/></div>
  <div className="shrink-0 border-b border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{!chatsReady ? "Cargando conversaciones…" : <><span className="font-semibold tabular-nums text-foreground">{rows.length.toLocaleString("es-AR")}</span> {rows.length===1?"conversación":"conversaciones"}</>}</div>
  <div ref={listScroll} className="min-h-0 flex-1 overflow-y-auto">{!rows.length?<p className="p-4 text-center text-xs text-muted-foreground">{status.syncing?"Importando chats…":stageFilter?"No hay conversaciones en esta etapa":"Sin conversaciones"}</p>:rows.map(c=><div role="button" tabIndex={0} key={c.chat_id} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();open(c);}}} onPointerDown={e=>{clearPress();pressConsumed.current=false;if(e.pointerType==="touch"||e.pointerType==="pen"){pressOrigin.current={x:e.clientX,y:e.clientY};pressTimer.current=setTimeout(()=>{pressConsumed.current=true;setMenuChat(c);},550);}}} onPointerMove={e=>{if(Math.hypot(e.clientX-pressOrigin.current.x,e.clientY-pressOrigin.current.y)>10)clearPress();}} onPointerUp={clearPress} onPointerCancel={clearPress} onPointerLeave={clearPress} onClick={()=>{if(pressConsumed.current){pressConsumed.current=false;return;}open(c);}} onContextMenu={e=>{e.preventDefault();clearPress();pressConsumed.current=true;window.getSelection()?.removeAllRanges();setMenuChat(c);}} className={"wa-chat-row "+CHAT_LIST_ROW_CLASS+" "+(selected===c.chat_id?"wa-selected":"")}><ChatListContent name={title(c)} phone={c.phone?display(c.phone):""} preview={messagePreview(c.last_message)} unread={c.unread_count}  stageAt={stageDate(c)} agendaAt={followupDate(c)} now={now}>
 {c.labels.map(l=><span key={l.id} className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px]"><span className="size-2 rounded-full" style={{background:l.color||"var(--primary)"}}/>{l.name}</span>)}
 <ChatListStage name={effectiveStage(c)}/><MonthTag m={monthMap[monthKey(c)]} s={effectiveStage(c)}/>{crmMatches[c.chat_id]&&<span className="wa-crm-tag rounded px-1.5 py-0.5 text-[10px] font-semibold">CRM Valle</span>}
 </ChatListContent></div>)}</div>
 </aside>
 <Dialog open={!!menuChat} onOpenChange={v=>{if(!v)setMenuChat(null);}}><DialogContent className="max-w-xs p-4">{menuNoteDialog}<DialogHeader><DialogTitle>Opciones del chat</DialogTitle></DialogHeader>{menuChat&&<><p className="truncate text-sm font-semibold">{title(menuChat)}</p><MonthEdit k={monthKey(menuChat)} m={monthMap[monthKey(menuChat)]} disabled={!crmMatchesReady||crmMatches[menuChat.chat_id]?.editable===false}/><label className="text-xs">Etapa comercial<select className="mt-1 w-full rounded border bg-background p-2" disabled={!crmMatchesReady||menuLoading||crmSaving||crmMatches[menuChat.chat_id]?.editable===false||!!crmMatches[menuChat.chat_id]&&!menuDetail} value={crmMatches[menuChat.chat_id]?.editable===false?crmMatches[menuChat.chat_id].stage_id||"":menuDetail?menuDetail.stage_id||"":localStage(menuChat)} onChange={e=>void menuStage(e.target.value)}>{crmMatches[menuChat.chat_id]?.editable===false?<option value={crmMatches[menuChat.chat_id].stage_id||""}>{effectiveStage(menuChat)} · Otro asesor</option>:menuDetail?<><option value="" disabled>Sin estado</option>{menuDetail.stages?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</>:Array.from(new Set([...stages,localStage(menuChat)])).map(s=><option key={s}>{s}</option>)}</select></label>{canTransfer&&/^\d{10,15}$/.test(digitsOnly(menuChat.phone))&&<button type="button" className={button+" flex items-center justify-center gap-2"} onClick={()=>openTransfer(menuChat)}><ArrowRightLeft className="size-4"/>Derivar contacto</button>}<button className={button} onClick={()=>{schedule(menuChat);setMenuChat(null);}}>Agendar seguimiento</button>{menuChat.phone&&<button className={button} onClick={()=>void navigator.clipboard.writeText(display(menuChat.phone)).then(()=>toast.success("Teléfono copiado"))}>Copiar teléfono</button>}<button className={button} disabled={!connected||crmSaving} onClick={()=>void call("archive",{linkedNumber:linked,chatId:menuChat.chat_id,archived:!menuChat.archived}).then(()=>{setMenuChat(null);void loadChats();}).catch(()=>toast.error("No se pudo archivar"))}>{menuChat.archived?"Desarchivar":"Archivar"}</button></>}</DialogContent></Dialog>
 <Dialog open={!!transferChat} onOpenChange={v=>{if(!v&&!transferBusy)setTransferChat(null);}}><DialogContent className="max-w-xs p-4"><DialogHeader><DialogTitle>Derivar contacto</DialogTitle></DialogHeader>{transferChat&&<><p className="truncate text-sm font-semibold">{title(transferChat)}</p><p className="text-xs text-muted-foreground">El contacto pasará a la bandeja del asesor elegido.</p><label className="space-y-1 text-xs font-medium"><span>Asesor destinatario</span><select aria-label="Asesor destinatario" className="w-full rounded border border-border bg-background p-2 text-sm" value={targetAdvisor} onChange={e=>setTargetAdvisor(e.target.value)} disabled={transferBusy||transferLoading||transferError||!transferTargets.length}><option value="">{transferLoading?"Cargando asesores…":transferError?"No se pudieron cargar":transferTargets.length?"Elegí un asesor":"Sin asesores disponibles"}</option>{transferTargets.map(p=><option key={p.user_id} value={p.user_id}>{p.full_name?.trim()||"Asesor"}</option>)}</select></label><fieldset className="space-y-2 rounded-md border p-2 text-xs" disabled={transferBusy}><legend className="px-1 font-medium">¿Compartir el historial de este chat?</legend><label className="flex items-start gap-2"><input type="radio" name="share-private-history" checked={shareHistory===true} onChange={()=>setShareHistory(true)}/><span>Sí, mensajes, audios y archivos disponibles, con fechas originales.</span></label><label className="flex items-start gap-2"><input type="radio" name="share-private-history" checked={shareHistory===false} onChange={()=>setShareHistory(false)}/><span>No, solamente derivar el contacto.</span></label><p className="text-muted-foreground">Solo se comparte este chat hasta el momento de la derivación. Las notas privadas y otros chats permanecen privados.</p></fieldset>{transferError&&<p className="text-xs text-muted-foreground">Cerrá y volvé a abrir el diálogo para intentar nuevamente.</p>}<div className="flex justify-end gap-2"><button type="button" className={button} disabled={transferBusy} onClick={()=>setTransferChat(null)}>Cancelar</button><button type="button" className="rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50" disabled={!targetAdvisor||shareHistory===null||transferBusy||transferLoading||transferError||crmSaving} onClick={()=>void transferContact()}>{transferBusy?"Derivando…":"Confirmar derivación"}</button></div></>}</DialogContent></Dialog>
 {active?<section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"><header className="flex shrink-0 min-w-0 items-center gap-1.5 border-b border-border bg-card px-2 py-1.5">
 <button type="button" className={actionClass+" shrink-0 lg:hidden"} onClick={back} aria-label="Volver"><ArrowLeft className="size-4"/></button>
 <div className="min-w-0 flex-1">
  <p className="break-words text-sm font-semibold leading-tight [overflow-wrap:anywhere] line-clamp-2" title={title(active)}>{title(active)}</p>
  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-tight text-muted-foreground"><span className="tabular-nums">{display(active.phone)}</span>{match&&<span className="wa-crm-tag rounded px-1 py-0.5 text-[9px] font-semibold">CRM Valle</span>}</div>
 </div>
 <button type="button" className="hidden h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-1.5 text-[11px] font-semibold text-primary hover:bg-primary/20 lg:inline-flex" title="Agendar seguimiento" onClick={()=>schedule(active)}><CalendarPlus className="size-3.5"/><span>Agenda</span></button>
 {canTransfer&&/^\d{10,15}$/.test(digitsOnly(active.phone))&&<button type="button" title="Derivar a otro asesor" aria-label="Derivar a otro asesor" className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-primary/30 px-1.5 text-[11px] font-semibold text-primary hover:bg-muted sm:px-2.5" onClick={()=>openTransfer(active)} disabled={transferBusy}><ArrowRightLeft className="size-3.5 shrink-0"/><span>Derivar</span></button>}
 <DropdownMenu><DropdownMenuTrigger type="button" className={actionClass+" shrink-0"} aria-label="Más opciones del contacto" title="Más opciones"><MoreVertical className="size-4"/></DropdownMenuTrigger><DropdownMenuContent align="end" className="min-w-40">
 <DropdownMenuItem onClick={()=>{setAlias(active.alias||active.name);setEditing(true);}}><Pencil className="mr-2 size-4"/>Editar nombre</DropdownMenuItem>
 {active.phone&&<DropdownMenuItem onClick={()=>void navigator.clipboard.writeText(display(active.phone)).then(()=>toast.success("Teléfono copiado")).catch(()=>toast.error("No se pudo copiar"))}><Copy className="mr-2 size-4"/>Copiar teléfono</DropdownMenuItem>}
 <DropdownMenuItem disabled={!connected} onClick={()=>void call("archive",{linkedNumber:linked,chatId:active.chat_id,archived:!active.archived}).then(()=>{void loadChats();back();}).catch(()=>toast.error("No se pudo archivar"))}>{active.archived?"Desarchivar":"Archivar"}</DropdownMenuItem>
 </DropdownMenuContent></DropdownMenu>
 </header>
 {editing&&<div className="flex gap-2 border-b p-2"><input value={alias} onChange={e=>setAlias(e.target.value)} className="min-w-0 flex-1 rounded border px-2 text-sm"/><button className={button} onClick={async()=>{if(await patch({alias:alias.trim()||null}))setEditing(false);}}>Guardar</button></div>}
 <div className="grid shrink-0 min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 gap-y-1 border-b border-border bg-card px-2 py-1 text-xs">
 <label htmlFor="private-active-stage" className="flex min-w-0 items-center gap-1 font-semibold text-muted-foreground lg:col-start-1 lg:row-start-1">Etapa</label>
 <div className="col-span-2 flex min-w-0 flex-wrap items-center justify-end gap-1 lg:col-span-full lg:row-start-2">
 <MonthEdit k={monthKey(active)} m={monthMap[monthKey(active)]} disabled={!crmMatchesReady||match?.editable===false} showCall={false}/><button type="button" className="inline-flex h-7 items-center justify-center rounded border border-border px-1.5 text-[11px] font-medium hover:bg-muted lg:hidden" title="Agendar seguimiento" onClick={()=>schedule(active)}>⏰ <span className="ml-1">Agenda</span></button>
 </div>
 <select id="private-active-stage" title={currentStage} aria-label="Etapa comercial" value={match?match.stage_id||"":currentStage} disabled={!crmMatchesReady||crmSaving||match?.editable===false||!!match&&!detail} onChange={e=>void changeStage(e.target.value)} className="col-span-2 h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs font-medium lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:h-7">{match?<><option value="" disabled>Sin estado</option>{(detail?.stages||[]).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}{(!detail||!detail.stages?.some(s=>s.id===match.stage_id))&&match.stage_id&&<option value={match.stage_id}>{currentStage}{match.editable===false?" · Otro asesor":""}</option>}</>:Array.from(new Set([...stages,currentStage])).map(s=><option key={s}>{s}</option>)}</select>
 <RegisterCallButton key={monthKey(active)} k={monthKey(active)} disabled={!crmMatchesReady||match?.editable===false} withLabel mobileLabel className="justify-self-end lg:col-start-3 lg:row-start-1"/>
 {!crmMatchesReady&&<span className="col-span-full text-[10px] text-muted-foreground">Consultando etapa CRM…</span>}
 </div>
 <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-border px-2 py-1 text-xs"><button onClick={()=>setSummaryOpen(v=>!v)} className="font-semibold">Resumen {summaryOpen?"▴":"▾"}</button><div className="flex min-w-0 flex-wrap items-center gap-1.5"><FollowupSuggestion key={inbox.id+":"+linked+":"+active.chat_id} inboxId={inbox.id} linkedNumber={linked} chatId={active.chat_id}/><button onClick={()=>setNotesOpen(v=>!v)} className="font-semibold">Notas ({Number(!!active.wa_note)+Number(!!active.local_note)+privateNotes.length+(detail?.notes?.length||0)}) {notesOpen?"▴":"▾"}</button><button className="rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-muted" onClick={()=>{setNoteMode(true);setNote("");setEditingNote(null);}}>+ Nueva</button></div></div>
 {summaryOpen&&<div className="max-h-[25dvh] space-y-1 overflow-y-auto border-b border-border p-2 text-xs"><p>Teléfono: {display(active.phone)||"No disponible"}</p><p>Etiquetas: {active.labels.map(l=>l.name).join(", ")||"Sin etiquetas"}</p>{active.bot_state&&<div className="rounded border border-border p-2"><p className="font-semibold">Resumen del bot privado · {active.bot_state.status==="active"?"En curso":active.bot_state.status==="completed"?"Completo":active.bot_state.status==="timeout"?"Sin respuesta":active.bot_state.status==="manual"?"Atención manual":"Requiere atención"}</p>{botSummaryGroups(active.bot_state.vars,true).map(group=><div key={group.title} className="mt-1 border-t border-border/70 pt-1"><p className="text-[10px] font-semibold text-primary">{group.title}</p><dl className="grid grid-cols-2 gap-x-2 gap-y-0.5">{group.rows.map(row=><div key={row.key} className={`min-w-0 text-[11px] leading-tight [overflow-wrap:anywhere] ${row.wide||row.value.length>28?"col-span-2":""}`}><dt className="inline text-muted-foreground">{row.label}: </dt><dd className="inline whitespace-pre-wrap font-semibold">{row.value}</dd></div>)}</dl></div>)}</div>}{match&&match.editable!==false&&<div className="rounded border border-border p-2"><div className="flex items-center justify-between"><span className="wa-crm-tag rounded px-1.5 py-0.5 font-semibold">Resumen CRM Valle</span>{detail&&<button className={actionClass} onClick={()=>setCrmInfoDraft(crmInfo(detail))} aria-label="Editar resumen CRM"><Pencil className="size-3"/></button>}</div>{crmInfoDraft!==null?<><textarea className="w-full rounded border bg-background p-2" rows={4} value={crmInfoDraft} onChange={e=>setCrmInfoDraft(e.target.value)}/><button className={button} disabled={crmSaving} onClick={()=>void saveCrm("info")}>Guardar CRM</button> <button className={button} onClick={()=>setCrmInfoDraft(null)}>Cancelar</button></>:<p className="wa-selectable whitespace-pre-wrap break-words">{detail?crmInfo(detail)||"Sin información comercial":"Cargando resumen…"}</p>}</div>}</div>}
 {notesOpen&&<div className="max-h-[24dvh] space-y-1 overflow-y-auto border-b border-border p-2 text-xs">{match&&<div className="space-y-1 rounded border border-border p-2"><div className="flex items-center justify-between"><span className="wa-crm-tag rounded px-1.5 py-0.5 font-semibold">Notas CRM Valle</span><button className={button} disabled={!detail||crmSaving} onClick={()=>setCrmNoteDraft({text:""})}>+ Nota CRM</button></div><p className="text-[10px] text-muted-foreground">Estas notas se comparten con el CRM general. Las privadas no.</p>{crmNoteDraft&&<><textarea className="w-full rounded border bg-background p-2" rows={3} value={crmNoteDraft.text} onChange={e=>setCrmNoteDraft({...crmNoteDraft,text:e.target.value})}/><button className={button} disabled={crmSaving||!crmNoteDraft.text.trim()} onClick={()=>void saveCrm("note")}>Guardar CRM</button> <button className={button} onClick={()=>setCrmNoteDraft(null)}>Cancelar</button></>}{detail?.notes?.map(n=><div key={n.id} className="border-b border-border py-1"><div className="flex justify-between"><span className="text-[10px] text-muted-foreground">{fullChatDate(n.created_at)}</span>{!n.note_text.startsWith("audio-note:")&&<button className={actionClass} aria-label="Editar nota CRM" onClick={()=>setCrmNoteDraft({id:n.id,text:formatNote(n.note_text)})}><Pencil className="size-3"/></button>}</div><div className="wa-selectable"><NoteContent value={n.note_text}/></div></div>)}{detail&&!detail.notes?.length&&<p>Sin notas CRM.</p>}</div>}{active.wa_note&&<div className="rounded border border-border p-2"><p className="text-[10px] font-semibold text-primary">WhatsApp Business · Nota importada</p><p className="whitespace-pre-wrap break-words">{active.wa_note}</p><div className="mt-1 text-[10px] text-muted-foreground">Creada: {active.wa_note_created_at?fullChatDate(active.wa_note_created_at):"No informada"}<br/>Última edición: {active.wa_note_modified_at?fullChatDate(active.wa_note_modified_at):"No informada"}</div></div>}{active.local_note&&<p className="whitespace-pre-wrap"><b>Nota privada:</b> {active.local_note}</p>}{privateNotes.map(n=><div key={n.id} className="rounded bg-muted/40 p-2"><div className="flex items-center justify-between"><span className="text-[10px] text-muted-foreground">{new Date(n.created_at).toLocaleString("es-AR")}</span>{!n.audio_path&&<button className={actionClass} onClick={()=>{setNoteMode(true);setNote(n.body);setEditingNote(n.id);}} aria-label="Editar nota"><Pencil className="size-3"/></button>}</div>{n.body&&<p className="whitespace-pre-wrap break-words">{n.body}</p>}{n.audio_path&&<PrivateAudio path={n.audio_path}/>}</div>)}{!active.wa_note&&!active.local_note&&!privateNotes.length&&!detail?.notes?.length&&<p>Sin notas privadas.</p>}</div>}
 {messageLoadError&&<p role="alert" className="px-2 py-1 text-xs text-amber-600">No se pudieron actualizar los mensajes. <button className="underline" onClick={()=>void loadMessages()}>Reintentar</button></p>}
  <style>{`
.wa-private {--private-chat-surface:#efeae2;--private-chat-out:#d9fdd3;--private-chat-in:#fff;--private-chat-out-text:#152b20;--private-chat-in-text:#182329;--private-chat-link:#1d4ed8}
html[data-mode="dark"] .wa-private, .dark .wa-private {--private-chat-surface:#182129;--private-chat-out:#165847;--private-chat-in:#253440;--private-chat-out-text:#fff;--private-chat-in-text:#fff;--private-chat-link:#7dd3fc}
.wa-private .private-chat-out{background:var(--private-chat-out);color:var(--private-chat-out-text)}
.wa-private .private-chat-in{background:var(--private-chat-in);color:var(--private-chat-in-text)}
.wa-private .private-chat-bubble a{color:var(--private-chat-link)}
.wa-private .private-chat-first::before{content:"";position:absolute;top:0;border:4px solid transparent;pointer-events:none}
.wa-private .private-chat-first.private-chat-out{border-top-right-radius:3px}
.wa-private .private-chat-first.private-chat-out::before{right:-5px;border-left-color:var(--private-chat-out);border-top-color:var(--private-chat-out)}
.wa-private .private-chat-first.private-chat-in{border-top-left-radius:3px}
.wa-private .private-chat-first.private-chat-in::before{left:-5px;border-right-color:var(--private-chat-in);border-top-color:var(--private-chat-in)}
`}</style>
  <div ref={scroll} onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}} className="wa-chat-history min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-3 py-3 sm:px-5" style={{backgroundImage:"none",backgroundColor:"var(--private-chat-surface)"}}>{messages.length>=limit&&<button className={button+" mx-auto block"} onClick={()=>{if(scroll.current)scrollAnchor.current={height:scroll.current.scrollHeight,top:scroll.current.scrollTop};setLimit(v=>v+60);}}>Cargar anteriores</button>}{timeline.map((item,index)=><div key={item.kind==="message"?item.m.message_id:item.kind+item.n.id}>{(index===0||chatDay(timeline[index-1].date)!==chatDay(item.date))&&<div className="flex justify-center py-1.5"><span className="wa-day rounded-lg bg-card/95 px-3 py-1 text-[11px] font-medium shadow-sm">{chatDateSeparator(item.date,new Date(now))}</span></div>}{item.kind==="message"?<div className={"flex "+(item.m.from_me?"justify-end":"justify-start")}><div className={"private-chat-bubble crm-message-bubble relative min-w-0 max-w-[88%] rounded-xl px-3 py-1.5 text-[14px] shadow-sm sm:max-w-[74%] "+(item.m.from_me?"private-chat-out":"private-chat-in")+((index===0||chatDay(timeline[index-1].date)!==chatDay(item.date)||previousDirection(timeline[index-1])!==item.m.from_me)?" private-chat-first":"")}>{item.m.has_media&&<Media message={item.m} chatId={active.chat_id} phone={linked} inboxId={inbox.id}/>}{(item.m.body||!item.m.has_media)&&<MessageText body={item.m.body||item.m.kind}/>}<p className="text-right text-[10px] opacity-70" title={fullChatDate(item.date)}>{time(item.date)} {item.m.from_me&&<Check className="inline size-3"/>}</p></div></div>:<div className="flex justify-center"><div className="crm-internal-note max-w-[92%] rounded-lg px-3 py-2 text-xs"><div className="flex items-center gap-2 font-semibold"><LockKeyhole className="size-3"/>{item.kind==="private"?"Nota privada · Solo vos":"Nota CRM · Interna"}<span className="ml-auto font-normal">{time(item.date)}</span></div>{item.kind==="private"?<><p className="wa-selectable whitespace-pre-wrap break-words">{item.n.body}</p>{item.n.audio_path&&<PrivateAudio path={item.n.audio_path}/>}</>:<NoteContent value={item.n.note_text}/>}</div></div>}</div>)}</div>
 <div className="crm-composer shrink-0 border-t border-border bg-card p-1.5"><div className="mb-1 flex gap-1 text-xs"><button className={"rounded px-2 py-1 "+(!noteMode?"bg-primary text-primary-foreground":"bg-muted")} disabled={recording||!!recorded||busy} onClick={()=>setNoteMode(false)}>Escribir mensaje</button><button className={"rounded px-2 py-1 "+(noteMode?"bg-amber-200 text-amber-950":"bg-muted")} disabled={recording||!!recorded||busy} onClick={()=>setNoteMode(true)}>Agregar nota</button></div>{recording&&<div role="status" className="flex items-center gap-2 py-1 text-xs"><span className="size-2 animate-pulse rounded-full bg-red-500"/><span className="shrink-0">Grabando {String(Math.floor(recordSeconds/60)).padStart(2,"0")}:{String(recordSeconds%60).padStart(2,"0")}</span><progress max={300} value={recordSeconds} className="min-w-0 flex-1 accent-red-500"/><button className={button} onClick={()=>{recordTarget.current=null;rec.current?.stop();}}>Cancelar</button><button className={button} onClick={()=>rec.current?.stop()}>Detener</button></div>}{recorded&&<div className="flex items-center gap-2"><audio controls src={recordUrl} className="min-w-0 flex-1"/><button onClick={()=>setRecorded(null)} aria-label="Descartar audio"><X className="size-4"/></button><button className={button} onClick={()=>void send(recorded,"audio.webm")}>{noteMode?"Guardar audio":"Enviar audio"}</button></div>}
 <div className="flex items-end gap-1"><textarea rows={1} value={noteMode?note:text} onChange={e=>{(noteMode?setNote:setText)(e.target.value);e.currentTarget.style.height="auto";e.currentTarget.style.height=Math.min(e.currentTarget.scrollHeight,120)+"px";}} placeholder={noteMode?"Escribí una nota privada":"Escribí un mensaje"} className="min-h-[40px] min-w-0 flex-1 resize-none rounded-2xl border border-input bg-background px-3 py-2 text-sm"/>{!noteMode&&<><input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf" hidden onChange={e=>{const f=e.target.files?.[0];if(f)void send(f,f.name);e.target.value="";}}/><button className={actionClass} disabled={!connected||busy||recording} onClick={()=>fileInput.current?.click()} aria-label="Adjuntar"><Paperclip className="size-4"/></button></>}<button className={actionClass+" rounded-full bg-muted"} disabled={(!noteMode&&!connected)||busy||!!recorded} onClick={()=>recording?rec.current?.stop():void startRecord()} aria-label={recording?"Detener grabación":"Grabar audio"}>{recording?<Square className="size-4"/>:<Mic className="size-4"/>}</button><button className={"crm-send-action flex size-10 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-40 "+(noteMode?"bg-amber-700":"bg-[#087f63]")} disabled={busy||recording||!!recorded||(noteMode?!note.trim():!connected||!text.trim())} onClick={()=>void send()} aria-label={noteMode?"Guardar nota":"Enviar"}><Send className="size-4"/></button></div>{noteMode&&<p className="mt-1 text-[10px] text-muted-foreground">Nota interna · No se envía al cliente.</p>}</div>
 </section>:<div className="hidden flex-1 items-center justify-center text-sm text-muted-foreground lg:flex">Seleccioná una conversación</div>}
 </div>;
}
