"use client";
import { displayLocalPhone } from '@/lib/whatsapp/phone-utils';
import {NoteContent} from "./note-content";
import {BotIntakeSummary} from "./bot-intake-summary";
import {useCallback,useState} from 'react';import {toast} from 'sonner';import {Phone,ExternalLink,Save,Copy} from 'lucide-react';
import {useContactNotes} from '@/hooks/use-contact-notes';import {useSharedResource} from '@/hooks/use-shared-resource';import type {Contact} from '@/types';import {createClient} from '@/lib/supabase/client';import {useAuth} from '@/hooks/use-auth';import {useContactAliases} from '@/hooks/use-contact-aliases';import {Button} from '@/components/ui/button';import {Input} from '@/components/ui/input';import {Textarea} from '@/components/ui/textarea';import {TaskEditor,taskTitle,type AgendaTask} from '@/components/agenda/task-editor';
export function ContactSidebar({contact,conversationId}:{contact:Contact|null;conversationId?:string}){return contact?<ContactDetails key={contact.id+":"+(conversationId??"")} contact={contact} conversationId={conversationId}/>:null}
function ContactDetails({contact,conversationId}:{contact:Contact;conversationId?:string}){const {user,accountId}=useAuth();const {aliases,save}=useContactAliases();const [name,setName]=useState<string|null>(null);const {notes}=useContactNotes(contact.id);const [note,setNote]=useState('');const [saving,setSaving]=useState(false);const [open,setOpen]=useState(false);const [editing,setEditing]=useState<AgendaTask|null>(null);const [tasksOpen,setTasksOpen]=useState(false);
 const userId=user?.id;
 const loadTasks=useCallback(async(signal:AbortSignal)=>{const {data,error}=await createClient().from('advisor_tasks').select('*').eq('account_id',accountId!).eq('contact_id',contact.id).eq('user_id',userId!).order('completed').order('starts_at').abortSignal(signal);if(error)throw error;return (data??[]) as AgendaTask[]},[accountId,contact.id,userId]);
 const tasks=useSharedResource({key:tasksOpen&&accountId&&userId?JSON.stringify(['tasks',accountId,userId,contact.id]):'',load:loadTasks,events:['wacrm-agenda-changed'],tables:['agenda_row','advisor_tasks'],interval:120000}).data??[];
 async function add(){if(!user||!accountId||!note.trim()||saving)return;setSaving(true);const {error}=await createClient().from('contact_notes').insert({user_id:user.id,account_id:accountId,contact_id:contact.id,note_text:note.trim()});setSaving(false);if(error)toast.error('No se pudo guardar la nota');else{setNote('');window.dispatchEvent(new Event('wacrm:contact-notes-changed'));toast.success('Nota guardada')}}
 const phone=(contact.phone??'').replace(/\D/g,'');
 const localPhone=displayLocalPhone(contact.phone);
 return <aside className="contact-detail-panel flex h-full w-full min-w-0 flex-col overflow-y-auto overflow-x-hidden border-l border-border bg-card p-2 text-xs">
 <h3 className="mb-1.5 shrink-0 font-semibold">Seguimiento del cliente</h3>
 {conversationId&&<div className="mb-1.5 min-w-0 shrink-0 rounded-lg border border-border"><BotIntakeSummary key={conversationId} conversationId={conversationId} contactId={contact.id}/></div>}
 <section className="min-w-0 shrink-0 rounded-lg border border-border p-1.5" aria-label="Notas del cliente">
  <h4 className="mb-1 text-xs font-semibold">Notas ({notes.length})</h4>
  <div className="flex min-w-0 items-end gap-1">
   <Textarea aria-label="Nueva nota" value={note} onChange={e=>setNote(e.target.value)} rows={2} className="min-h-10 min-w-0 flex-1 resize-y px-1.5 py-1 text-[11px] leading-tight" placeholder="Agregar nota…"/>
   <Button variant="outline" size="sm" className="h-8 shrink-0 gap-1 px-2 text-[11px]" disabled={saving||!note.trim()} onClick={()=>void add()}><Save className="size-3" aria-hidden="true"/>{saving?"Guardando…":"Guardar"}</Button>
  </div>
  {notes.length===0?<p className="mt-1 text-[10px] text-muted-foreground">Sin notas anteriores.</p>:<div className="mt-1 max-h-28 space-y-0.5 overflow-y-auto border-t border-border/70 pr-1" aria-label="Notas guardadas">{notes.map(n=><article key={n.id} className="min-w-0 break-words border-b border-border/60 py-1 text-[11px] leading-tight last:border-0 [overflow-wrap:anywhere]"><time className="mb-0.5 block text-[10px] tabular-nums text-muted-foreground">{historyDate.format(new Date(n.created_at))} · {historyTime.format(new Date(n.created_at))}</time><NoteContent value={n.note_text}/></article>)}</div>}
 </section>

 <details onToggle={event=>setTasksOpen(event.currentTarget.open)} className="mt-1.5 shrink-0 rounded-lg border border-border p-1.5">
 <summary className="cursor-pointer text-xs font-semibold">Datos del contacto y agenda</summary>
 <div className="mt-2">
  <label className="grid gap-1 text-xs">Nombre para mí<div className="flex min-w-0 gap-1"><Input value={name??aliases[contact.id]??''} placeholder={contact.name??'Nombre personalizado'} onChange={e=>setName(e.target.value)} className="min-h-9 text-xs" maxLength={180}/><Button variant="outline" size="icon-sm" aria-label="Guardar nombre para mí" onClick={()=>void save(contact.id,name??aliases[contact.id]??'').then(ok=>ok?toast.success('Nombre personal guardado'):toast.error('No se pudo guardar'))}><Save className="size-3"/></Button></div></label>
 {contact.phone&&<div className="my-2 flex items-center gap-1 break-all"><Phone className="size-3 shrink-0"/><span className="min-w-0 break-all crm-phone-display">{localPhone}</span><Button variant="outline" size="icon-sm" aria-label="Copiar teléfono" title="Copiar teléfono" onClick={()=>void navigator.clipboard.writeText(localPhone).then(()=>toast.success('Teléfono copiado')).catch(()=>toast.error('No se pudo copiar el teléfono'))}><Copy className="size-3"/></Button></div>}
 {phone&&<a className="mb-3 flex min-h-9 items-center justify-center gap-1 rounded-lg border border-border px-2 text-center text-xs font-medium hover:bg-muted" target="_blank" rel="noreferrer" href={`https://wa.me/${phone}`}><ExternalLink className="size-3"/>Abrir en mi WhatsApp</a>}
 <Button size="sm" className="mb-2 text-xs" onClick={()=>{setEditing(null);setOpen(true)}}>Agendar llamada o entrevista</Button>
 {tasks.length>0&&<div className="mb-3 space-y-2"><h4 className="font-semibold">Actividades de este contacto</h4>{tasks.map((task,index)=><div key={task.id} className="rounded border border-border p-2">{task.completed&&(index===0||!tasks[index-1].completed)&&<h5 className="mb-2 font-semibold">Completadas</h5>}<label className="flex items-start gap-2"><input type="checkbox" className="mt-1 shrink-0" checked={task.completed} onChange={()=>void createClient().from('advisor_tasks').update({completed:!task.completed}).eq('id',task.id).then(({error})=>{if(error)toast.error('No se pudo actualizar');else window.dispatchEvent(new Event('wacrm-agenda-changed'))})}/><span className={`min-w-0 break-words ${task.completed?'line-through':''}`}>{taskTitle(task)}<span className="block text-[.7rem] text-muted-foreground">{new Date(task.starts_at).toLocaleString('es-AR')}</span></span></label><button className="mt-1 text-primary underline" onClick={()=>{setEditing(task);setOpen(true)}}>Editar</button></div>)}</div>}

 </div>
 </details>
 <StageHistory contactId={contact.id}/>
 <CallHistory contactId={contact.id}/>
 <TaskEditor open={open} onOpenChange={setOpen} task={editing} contact={contact}/></aside>;
}

type StageHistoryRow={id:string;previous_stage:string|null;new_stage:string;changed_at:string;event_type:string;actor_name:string|null};
const historyDate=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Salta',day:'2-digit',month:'2-digit',year:'numeric'});
const historyTime=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Salta',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function StageHistory({contactId}:{contactId:string}){
 const {accountId,user,accountRole}=useAuth();
 const load=useCallback(async(signal:AbortSignal)=>{const {data,error}=await createClient().from('contact_stage_history').select('id,previous_stage,new_stage,changed_at,event_type,actor_name').eq('account_id',accountId!).eq('contact_id',contactId).order('changed_at',{ascending:false}).order('id',{ascending:false}).limit(50).abortSignal(signal);if(error)throw error;return (data??[]) as StageHistoryRow[]},[accountId,contactId]);
 const r=useSharedResource({key:accountId&&user?.id&&accountRole?JSON.stringify(['history',accountId,user.id,accountRole,contactId]):'',load,events:['wacrm:sales-stage-changed'],tables:['contact_stage_history'],interval:120000});
 const rows=r.data??null,failed=!r.loading&&!rows;
 return <section className="mt-1.5 shrink-0 border-t border-border pt-1.5" aria-label="Historial de estados y derivaciones">
 <h4 className="mb-1 text-xs font-semibold">Historial de estados y derivaciones</h4>
 {failed&&<p className="text-[10px] text-muted-foreground">No se pudo actualizar el historial.</p>}
 {!rows&&!failed&&<p className="text-[10px] text-muted-foreground">Cargando…</p>}
 {rows?.length===0&&<p className="text-[10px] text-muted-foreground">Todavía no hay cambios registrados.</p>}
 {!!rows?.length&&<div className="max-h-28 space-y-0.5 overflow-y-auto pr-1">{rows.map(row=>{const at=new Date(row.changed_at);return <div key={row.id} className="border-b border-border/60 py-1 last:border-0"><time dateTime={row.changed_at} className="block text-[10px] tabular-nums text-muted-foreground">{historyDate.format(at)} · {historyTime.format(at)}</time><p className="break-words text-[11px] leading-tight">{row.event_type==="assignment"&&<span className="font-medium text-primary">Derivación · </span>}<span className="text-muted-foreground">{row.previous_stage||'Sin estado'} → </span><span className="font-medium">{row.new_stage}</span>{row.event_type==="assignment"&&row.actor_name&&<span className="block text-[10px] text-muted-foreground">Por {row.actor_name}</span>}</p></div>})}</div>}
 {rows?.length===50&&<p className="mt-1 text-[10px] text-muted-foreground">Últimos 50 cambios.</p>}
 </section>;
}

type CallHistoryRow={id:string;happened:string;advisor:string|null};
type CallHistoryPage={total:number;rows:CallHistoryRow[]};
const CALL_PAGE_SIZE=25;
function CallHistory({contactId}:{contactId:string}){
 const {accountId,user,accountRole}=useAuth();
 const [offset,setOffset]=useState(0);
 const load=useCallback(async(signal:AbortSignal)=>{
  const {data,error}=await createClient().rpc('valle_call_history',{p_account:accountId!,p_contact:contactId,p_offset:offset}).abortSignal(signal);
  if(error)throw error;
  return (data??{total:0,rows:[]}) as CallHistoryPage;
 },[accountId,contactId,offset]);
 const r=useSharedResource({key:accountId&&user?.id&&accountRole?JSON.stringify(['call-history',accountId,user.id,accountRole,contactId,offset]):'',load,events:['wacrm:call-attempt-registered'],tables:['deals'],interval:120000});
 const result=r.data,rows=result?.rows??[],total=result?.total??0;
 return <section className="mt-1.5 shrink-0 border-t border-border pt-1.5" aria-label="Registro de llamadas">
  <h4 className="mb-1 text-xs font-semibold">Registro de llamadas{result?(' ('+total+')'):''}</h4>
  {!result&&(r.loading?<p className="text-[10px] text-muted-foreground">Cargando llamadas…</p>:<p className="text-[10px] text-muted-foreground">No se pudo cargar el registro.</p>)}
  {result&&total===0&&<p className="text-[10px] text-muted-foreground">Sin llamadas registradas.</p>}
  {!!rows.length&&<div className="max-h-32 space-y-0.5 overflow-y-auto pr-1" aria-label="Intentos de llamada registrados">{rows.map(row=><article key={row.id} className="flex min-w-0 items-start gap-1.5 border-b border-border/60 py-1 last:border-0"><Phone className="mt-0.5 size-3 shrink-0 text-primary" aria-hidden="true"/><div className="min-w-0 flex-1"><time dateTime={row.happened} className="block text-[10px] font-medium tabular-nums text-foreground">{historyDate.format(new Date(row.happened))} · {historyTime.format(new Date(row.happened))}</time><p className="break-words text-[10px] text-muted-foreground">{row.advisor?.trim()||'Asesor no disponible'}</p></div></article>)}</div>}
  {result&&total>CALL_PAGE_SIZE&&<nav aria-label="Páginas del registro de llamadas" className="mt-1 flex items-center justify-between gap-1 text-[10px]">
   <button type="button" disabled={offset===0} className="rounded px-1 text-primary hover:bg-muted disabled:opacity-40" onClick={()=>setOffset(v=>Math.max(0,v-CALL_PAGE_SIZE))}>Recientes</button>
   <span className="tabular-nums text-muted-foreground">{Math.floor(offset/CALL_PAGE_SIZE)+1}/{Math.ceil(total/CALL_PAGE_SIZE)}</span>
   <button type="button" disabled={offset+CALL_PAGE_SIZE>=total} className="rounded px-1 text-primary hover:bg-muted disabled:opacity-40" onClick={()=>setOffset(v=>v+CALL_PAGE_SIZE)}>Anteriores</button>
  </nav>}
 </section>;
}
