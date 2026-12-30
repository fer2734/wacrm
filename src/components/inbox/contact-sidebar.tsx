"use client";

import { NoteContent } from "./note-content";
import { AssignmentHistory } from "./assignment-history";
import { BotIntakeSummary } from "./bot-intake-summary";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { CalendarDays, Phone, Plus, Save, StickyNote } from "lucide-react";
import { useContactNotes } from "@/hooks/use-contact-notes";
import { useNoteDraft } from "@/hooks/use-note-draft";
import { useSharedResource } from "@/hooks/use-shared-resource";
import type { Contact } from "@/types";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { TaskEditor, taskTitle, type AgendaTask } from "@/components/agenda/task-editor";
import { agendaPhone } from "@/lib/agenda/use-list-agenda";
type ClientTask = AgendaTask & { user_id: string };

type SidebarProps = {conversationId?:string; assignedAgentId?:string|null; assignedAt?:string|null};
export function ContactSidebar({ contact, ...props }: {contact:Contact|null} & SidebarProps) {
  return contact ? <ContactDetails key={contact.id + ":" + (props.conversationId ?? "")} contact={contact} {...props} /> : null;
}

function ContactDetails({ contact, conversationId, assignedAgentId, assignedAt }: {contact:Contact} & SidebarProps) {
  const { user, accountId, accountRole, canManageMembers } = useAuth();
  const { notes, loading: notesLoading } = useContactNotes(contact.id);
  const draft = useNoteDraft(accountId, user?.id, contact.id);
  const note = draft.value ?? "";
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AgendaTask | null>(null);
  const [updatingTask, setUpdatingTask] = useState<string | null>(null);
  const userId = user?.id;
  const phone = agendaPhone(contact.phone);
  const loadTasks = useCallback(async (signal: AbortSignal) => {
    let query = createClient().from("advisor_tasks").select("*").eq("account_id", accountId!);
    if (!canManageMembers) query = query.eq("user_id", userId!);
    // Also find manually scheduled tasks with an unlinked, normalized phone.
    if (phone) {
      const variants = phone.length === 10 ? [phone, "54" + phone, "549" + phone, "+54" + phone, "+549" + phone] : [phone, "+" + phone];
      query = query.or(`contact_id.eq.${contact.id},and(contact_id.is.null,client_phone.in.(${variants.join(",")}))`);
    } else query = query.eq("contact_id", contact.id);
    const { data, error } = await query.order("completed").order("starts_at").abortSignal(signal);
    if (error) throw error;
    return (data ?? []) as ClientTask[];
  }, [accountId, contact.id, phone, userId, canManageMembers]);
  const agenda = useSharedResource({ key: accountId && userId && accountRole ? JSON.stringify(["client-agenda", accountId, userId, accountRole, canManageMembers, contact.id, phone]) : "", load: loadTasks, events: ["wacrm-agenda-changed"], tables: ["agenda_row", "advisor_tasks"], interval: 120000, retain:true });
  const pending = (agenda.data ?? []).filter(task => !task.completed);
  const completed = (agenda.data ?? []).filter(task => task.completed);

  async function add() {
    if (!user || !accountId || !note.trim() || saving) return;
    const release = draft.beginSave();
    if (!release) return;
    setSaving(true);
    try {
      const { error } = await createClient().from("contact_notes").insert({ user_id: user.id, account_id: accountId, contact_id: contact.id, note_text: note.trim() });
      if (error) throw error;
      draft.clearIfUnchanged(draft.value);
      window.dispatchEvent(new Event("wacrm:contact-notes-changed"));
      toast.success("Nota guardada");
    } catch { toast.error("No se pudo guardar la nota. Conservamos el borrador."); }
    finally { release(); setSaving(false); }
  }

  async function toggleTask(task: ClientTask) {
    if (!userId || !accountId || updatingTask || task.user_id !== userId) return;
    setUpdatingTask(task.id);
    try {
      const { error } = await createClient().from("advisor_tasks").update({ completed: !task.completed }).eq("id", task.id).eq("account_id", accountId).eq("user_id", userId);
      if (error) throw error;
      window.dispatchEvent(new Event("wacrm-agenda-changed"));
    } catch { toast.error("No se pudo actualizar la actividad"); }
    finally { setUpdatingTask(null); }
  }

  function taskCard(task: ClientTask) {
    const editable = task.user_id === userId;
    const overdue = !task.completed && Date.parse(task.starts_at) < Date.now();
    return <article key={task.id} className="min-w-0 rounded-md border border-border bg-background p-2">
      <div className="flex items-start gap-2">
        <input type="checkbox" aria-label={task.completed ? "Marcar pendiente" : "Marcar completada"} className="mt-0.5 size-4 shrink-0 accent-primary" checked={task.completed} disabled={!editable || !!updatingTask} onChange={() => void toggleTask(task)} />
        <div className="min-w-0 flex-1">
          <p className={`break-words text-xs font-medium [overflow-wrap:anywhere] ${task.completed ? "line-through text-muted-foreground" : ""}`}>{taskTitle(task)}</p>
          <time dateTime={task.starts_at} className="mt-0.5 block text-[11px] tabular-nums text-muted-foreground">{historyDate.format(new Date(task.starts_at))} · {historyTime.format(new Date(task.starts_at))}</time>
          {overdue && <span className="mt-1 inline-block rounded bg-red-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 dark:text-red-300">Vencida</span>}
        </div>
        {editable ? <button type="button" className="shrink-0 text-[11px] font-medium text-primary hover:underline" onClick={() => { setEditing(task); setOpen(true); }}>Editar</button> : <span className="shrink-0 text-[10px] text-muted-foreground">Otro asesor</span>}
      </div>
    </article>;
  }

  return <aside className="contact-detail-panel flex h-full w-full min-w-0 flex-col overflow-y-auto overflow-x-hidden border-l border-border bg-card p-2 text-xs">
    <h3 className="mb-2 shrink-0 font-semibold">Seguimiento del cliente</h3>
    <AssignmentHistory contactId={contact.id} assignedAgentId={assignedAgentId} assignedAt={assignedAt} />
    {conversationId && <div className="mb-2 min-w-0 shrink-0 rounded-lg border border-border"><BotIntakeSummary key={conversationId} conversationId={conversationId} contactId={contact.id} /></div>}
    <section className="min-w-0 shrink-0 rounded-lg border border-primary/30 bg-primary/[0.04] p-2" aria-label="Notas del cliente">
      <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><StickyNote className="size-4 shrink-0 text-primary" aria-hidden="true" /> Notas ({notes.length})</h4>
      <Textarea aria-label="Nueva nota" value={note} onChange={e => draft.setValue(e.target.value)} rows={4} maxLength={10000} disabled={!draft.ready || saving} className="field-sizing-fixed min-h-[108px] resize-y bg-background px-2.5 py-2 text-sm leading-relaxed" placeholder="Escribí una nota de seguimiento…" />
      <div className="mt-1.5 flex min-w-0 flex-wrap items-center justify-between gap-1.5">
        <span className="min-w-0 flex-1 text-[11px] text-muted-foreground" role="status">{note ? (draft.persistent ? "Borrador autoguardado" : "Borrador no persistente. Guardalo antes de salir.") : "Autoguardado de borrador"}</span>
        <Button size="sm" className="h-8 shrink-0 gap-1 px-2.5 text-xs" disabled={!draft.ready || saving || !note.trim()} onClick={() => void add()}><Save className="size-3.5" aria-hidden="true" />{saving ? "Guardando…" : "Guardar"}</Button>
      </div>
      {notes.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">{notesLoading ? "Cargando notas…" : "Sin notas anteriores."}</p> :
        <div className="mt-2 max-h-64 space-y-2 overflow-y-auto pr-0.5" aria-label="Notas guardadas">
          {notes.map(n => <article key={n.id} className="min-w-0 break-words rounded-md border border-border border-l-[3px] border-l-primary/70 bg-background px-2.5 py-2 [overflow-wrap:anywhere]">
            <time dateTime={n.created_at} className="mb-1 block text-[11px] tabular-nums text-muted-foreground">{historyDate.format(new Date(n.created_at))} · {historyTime.format(new Date(n.created_at))}</time>
            <NoteContent value={n.note_text} textSize="text-sm" />
          </article>)}
        </div>}
    </section>
    <section className="mt-2 min-w-0 shrink-0 rounded-lg border border-border p-2" aria-label="Agenda del cliente">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5">
        <h4 className="flex items-center gap-1.5 text-sm font-semibold"><CalendarDays className="size-4 shrink-0 text-primary" aria-hidden="true" /> Agenda del cliente</h4>
        {agenda.data && <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${pending.length ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-muted text-muted-foreground"}`}>{pending.length} pendiente{pending.length === 1 ? "" : "s"}</span>}
      </div>
      {!agenda.data ? <p className="mb-2 text-xs text-muted-foreground">{agenda.loading ? "Cargando agenda…" : "No se pudo cargar la agenda."}</p> : pending.length ? <div className="mb-2 space-y-1.5">{pending.map(taskCard)}</div> : <p className="mb-2 text-xs text-muted-foreground">Sin actividades pendientes.</p>}
      <Button variant="outline" size="sm" className="w-full gap-1 text-xs" onClick={() => { setEditing(null); setOpen(true); }}><Plus className="size-3.5" aria-hidden="true" /> Agendar llamada o entrevista</Button>
      {completed.length > 0 && <details className="mt-2 border-t border-border pt-2"><summary className="cursor-pointer text-xs font-medium text-muted-foreground">Completadas ({completed.length})</summary><div className="mt-1.5 space-y-1.5">{completed.map(taskCard)}</div></details>}
    </section>
    <StageHistory contactId={contact.id} />
    <CallHistory contactId={contact.id} />
    <TaskEditor open={open} onOpenChange={setOpen} task={editing} contact={contact} />
  </aside>;
}

type StageHistoryRow={id:string;previous_stage:string|null;new_stage:string;changed_at:string;event_type:string;actor_name:string|null};
const historyDate=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Salta',day:'2-digit',month:'2-digit',year:'numeric'});
const historyTime=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Salta',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function StageHistory({contactId}:{contactId:string}){
 const {accountId,user,accountRole}=useAuth();
 const load=useCallback(async(signal:AbortSignal)=>{const {data,error}=await createClient().from('contact_stage_history').select('id,previous_stage,new_stage,changed_at,event_type,actor_name').eq('account_id',accountId!).eq('contact_id',contactId).eq('event_type','stage').order('changed_at',{ascending:false}).order('id',{ascending:false}).limit(50).abortSignal(signal);if(error)throw error;return (data??[]) as StageHistoryRow[]},[accountId,contactId]);
 const r=useSharedResource({key:accountId&&user?.id&&accountRole?JSON.stringify(['history',accountId,user.id,accountRole,contactId]):'',load,events:['wacrm:sales-stage-changed'],tables:['contact_stage_history'],interval:120000,retain:true});
 const rows=r.data??null,failed=!r.loading&&!rows;
 return <section className="mt-1.5 shrink-0 border-t border-border pt-1.5" aria-label="Historial de estados">
 <h4 className="mb-1 text-xs font-semibold">Historial de estados</h4>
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
 const r=useSharedResource({key:accountId&&user?.id&&accountRole?JSON.stringify(['call-history',accountId,user.id,accountRole,contactId,offset]):'',load,events:['wacrm:call-attempt-registered'],tables:['deals'],interval:120000,retain:true});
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
