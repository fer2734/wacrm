"use client";
import {readSharedList} from "@/lib/supabase/shared-list-cache";
import { displayLocalPhone } from '@/lib/whatsapp/phone-utils';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {DndContext,DragOverlay,closestCenter,PointerSensor,TouchSensor,KeyboardSensor,useSensor,useSensors,useDraggable,useDroppable,type DragEndEvent} from '@dnd-kit/core';
import {CalendarDays,ChevronLeft,ChevronRight,GripVertical,Plus,Pencil} from 'lucide-react';
import {toast} from 'sonner';import {createClient} from '@/lib/supabase/client';import {useAuth} from '@/hooks/use-auth';import {dayKey,monthDays,moveToDay} from '@/lib/agenda/dates';import {Button} from '@/components/ui/button';import {TaskEditor,taskTitle,TASK_KINDS,type AgendaTask} from './task-editor';
type TeamTask=AgendaTask & {user_id:string};
type Seller={user_id:string;full_name:string|null};
export function AdvisorAgenda({contactId}:{contactId?:string|null}){
 const db=useMemo(()=>createClient(),[]);const {user,accountId,canManageMembers}=useAuth();const [seller,setSeller]=useState('all');const [sellers,setSellers]=useState<Seller[]>([]);const [month,setMonth]=useState(()=>new Date());const [day,setDay]=useState(()=>dayKey(new Date()));const [filterDay,setFilterDay]=useState(false);const [tab,setTab]=useState<'pending'|'completed'>('pending');const [dragged,setDragged]=useState<AgendaTask|null>(null);const [tasks,setTasks]=useState<TeamTask[]>([]);const [open,setOpen]=useState(false);const [editing,setEditing]=useState<AgendaTask|null>(null);const [contact,setContact]=useState<{id:string;name?:string|null;phone?:string|null}|null>(null);const [loading,setLoading]=useState(true);const [now,setNow]=useState(()=>Date.now());const request=useRef(0);const activeRequest=useRef<AbortController|null>(null);
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),30000);return()=>window.clearInterval(timer)},[]);
 const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}),useSensor(TouchSensor,{activationConstraint:{delay:250,tolerance:8}}),useSensor(KeyboardSensor));
 const refresh=useCallback(async()=>{if(!user||!accountId)return;const version=++request.current;activeRequest.current?.abort();const controller=new AbortController();activeRequest.current=controller;try{const authorized=()=>{let q=db.from('advisor_tasks').select('*').eq('account_id',accountId);if(!canManageMembers)q=q.eq('user_id',user.id);return q;};const rows=await readSharedList<TeamTask>({table:"advisor_tasks",key:"all",identity:accountId+":"+user.id,id:r=>r.id,sort:(a,b)=>a.starts_at.localeCompare(b.starts_at)||a.id.localeCompare(b.id),signal:controller.signal,full:async()=>{const result:TeamTask[]=[];for(let offset=0;;offset+=500){const {data,error}=await authorized().order('starts_at').order('id').range(offset,offset+499).abortSignal(controller.signal);if(error)throw error;result.push(...((data??[]) as TeamTask[]));if(!data||data.length<500)break;}return result;},delta:async ids=>{const {data,error}=await authorized().in('id',ids).abortSignal(controller.signal);if(error)throw error;return (data??[]) as TeamTask[];}});if(version===request.current&&!controller.signal.aborted)setTasks(rows);}catch{if(version===request.current&&!controller.signal.aborted)toast.error('No se pudo cargar la agenda');}finally{if(version===request.current&&!controller.signal.aborted)setLoading(false)}},[db,user?.id,accountId,canManageMembers]);
 useEffect(()=>{if(!canManageMembers||!accountId)return;let active=true;void db.from('profiles').select('user_id,full_name').eq('account_id',accountId).in('account_role',['owner','admin','agent']).order('full_name').then(({data,error})=>{if(active&&!error)setSellers(data??[])});return()=>{active=false}},[db,accountId,canManageMembers]);
 useEffect(()=>{void Promise.resolve().then(refresh);const sync=()=>void refresh();window.addEventListener('focus',sync);window.addEventListener('wacrm-agenda-changed',sync);const timer=window.setInterval(()=>{if(document.visibilityState==='visible')sync()},120000);return()=>{request.current++;activeRequest.current?.abort();window.clearInterval(timer);window.removeEventListener('focus',sync);window.removeEventListener('wacrm-agenda-changed',sync)}},[refresh]);
 useEffect(()=>{
 let disposed=false;const versions=new Map<string,number>();
 const changed=(event:Event)=>{const c=(event as CustomEvent).detail;if(c?.table==='*'||c?.table==='profiles'){void refresh();return;}
 if(c?.table!=='agenda_row'||typeof c.rowId!=='string'||!accountId||!user?.id)return;
 const id=c.rowId,v=(versions.get(id)??0)+1;versions.set(id,v);
 if(c.revoked||c.op==='DELETE'){setTasks(old=>old.filter(row=>row.id!==id));return;}
 void(async()=>{try{let query=db.from('advisor_tasks').select('*').eq('id',id).eq('account_id',accountId);if(!canManageMembers)query=query.eq('user_id',user.id);const {data,error}=await query.maybeSingle();if(disposed||versions.get(id)!==v)return;if(error)throw error;setTasks(old=>{const next=old.filter(row=>row.id!==id);if(data)next.push(data as TeamTask);return next.sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.id.localeCompare(b.id));});}catch{if(!disposed)void refresh();}})();
 };window.addEventListener('wacrm:cache-change',changed);return()=>{disposed=true;window.removeEventListener('wacrm:cache-change',changed)};
 },[refresh,db,accountId,user?.id,canManageMembers]);
 useEffect(()=>{if(!contactId)return;let cancelled=false;void db.from('contacts').select('id,name,phone').eq('id',contactId).maybeSingle().then(({data})=>{if(!cancelled&&data){setContact(data);setEditing(null);setOpen(true)}});return()=>{cancelled=true}},[db,contactId]);
 async function update(id:string,patch:Partial<AgendaTask>){const {error}=await db.from('advisor_tasks').update(patch).eq('id',id).eq('user_id',user!.id);if(error)toast.error('No se pudo actualizar');else window.dispatchEvent(new Event('wacrm-agenda-changed'))}
 async function drop(e:DragEndEvent){if(!e.over)return;const task=tasks.find(t=>t.id===String(e.active.id));const target=String(e.over.id);if(task&&task.user_id===user?.id&&/^\d{4}-\d{2}-\d{2}$/.test(target)){await update(task.id,{starts_at:moveToDay(task.starts_at,target)});setDay(target)}}
 const visibleTasks=useMemo(()=>tasks.filter(t=>canManageMembers?seller==='all'||t.user_id===seller:t.user_id===user?.id),[tasks,canManageMembers,seller,user?.id]);
 const pending=visibleTasks.filter(t=>!t.completed&&(!filterDay||dayKey(new Date(t.starts_at))===day));
 const completed=visibleTasks.filter(t=>t.completed&&(!filterDay||dayKey(new Date(t.starts_at))===day)).sort((a,b)=>Date.parse(b.starts_at)-Date.parse(a.starts_at));
 const counts=useMemo(()=>{const map=new Map<string,{pending:number;completed:number}>();for(const t of visibleTasks){const key=dayKey(new Date(t.starts_at));const count=map.get(key)??{pending:0,completed:0};count[t.completed?'completed':'pending']++;map.set(key,count);}return map;},[visibleTasks]);
 const items=tab==='pending'?pending:completed;
 return <section className="mx-auto min-w-0 max-w-7xl space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-bold">{canManageMembers?"Agenda del equipo":"Mi agenda"}</h2>{canManageMembers&&<select aria-label="Filtrar agenda por vendedor" value={seller} onChange={e=>setSeller(e.target.value)} className="h-8 max-w-full rounded-md border border-border bg-background px-2 text-xs"><option value="all">Todos los vendedores</option>{user&&<option value={user.id}>Mi agenda</option>}{sellers.filter(p=>p.user_id!==user?.id).map(p=><option key={p.user_id} value={p.user_id}>{p.full_name||"Vendedor"}</option>)}</select>}<Button size="sm" onClick={()=>{setEditing(null);setContact(null);setOpen(true)}}><Plus/>Agendar</Button></div>
 <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={e=>setDragged(tasks.find(t=>t.id===String(e.active.id))??null)} onDragCancel={()=>setDragged(null)} onDragEnd={e=>{setDragged(null);void drop(e)}}>
 <div className="space-y-2">
 <section aria-label="Listado de actividades" className="min-w-0 rounded-lg border border-border bg-card">
 <div className="flex flex-wrap items-center justify-between gap-1 border-b border-border px-2">
 <div role="group" aria-label="Estado de actividades" className="flex gap-1">{(['pending','completed'] as const).map(v=><button type="button" key={v} aria-pressed={tab===v} onClick={()=>setTab(v)} className={`border-b-2 px-2 py-2 text-xs font-semibold ${tab===v?'border-primary text-primary':'border-transparent text-muted-foreground hover:text-foreground'}`}>{v==='pending'?'Pendientes':'Cumplidos'} ({v==='pending'?pending.length:completed.length})</button>)}</div>
 <div className="flex items-center gap-1 text-[11px] text-muted-foreground">{filterDay?new Date(day+'T12:00').toLocaleDateString('es-AR'):'Todas las fechas'}{filterDay&&<Button size="sm" variant="ghost" className="h-7" onClick={()=>setFilterDay(false)}>Ver todas</Button>}</div></div>
 {loading?<p className="p-3 text-xs text-muted-foreground">Cargando…</p>:items.length?<div className="max-h-[48vh] min-h-0 overflow-auto" tabIndex={0} aria-label={tab==='pending'?'Listado de pendientes':'Listado de cumplidos'}>
 <div className="sticky top-0 z-10 hidden grid-cols-[40px_minmax(100px,1fr)_minmax(125px,1.2fr)_minmax(105px,.9fr)_82px_44px_76px_26px] gap-1.5 border-b border-border bg-primary/10 px-2 py-1 text-[11px] font-semibold text-foreground lg:grid"><span/><span>Actividad</span><span>Cliente</span><span>Teléfono</span><span>Fecha</span><span>Hora</span><span>Estado</span><span aria-label="Acción"/></div>
 {items.map(t=><TaskRow key={t.id} task={t} sellerName={canManageMembers?(t.user_id===user?.id?'Mi agenda':sellers.find(p=>p.user_id===t.user_id)?.full_name||'Vendedor'):undefined} editable={t.user_id===user?.id} overdue={!t.completed&&Date.parse(t.starts_at)<now} onEdit={()=>{setEditing(t);setContact(null);setOpen(true)}} onComplete={()=>void update(t.id,{completed:!t.completed})}/>)}
 </div>:<p className="px-3 py-3 text-xs text-muted-foreground">{filterDay?'Sin actividades de este estado para el día.':tab==='pending'?'No tenés actividades pendientes.':'Todavía no hay actividades cumplidas.'}</p>}
 </section>
 <section aria-label="Calendario mensual" className="mx-auto w-full max-w-2xl rounded-lg border border-border bg-card px-2 py-1.5">
 <div className="mb-1 flex items-center justify-between"><Button variant="outline" size="icon-sm" aria-label="Mes anterior" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}><ChevronLeft/></Button><h3 className="flex items-center gap-1 text-xs font-bold capitalize sm:text-sm"><CalendarDays className="size-4 text-primary"/>{month.toLocaleDateString('es-AR',{month:'long',year:'numeric'})}</h3><div className="flex items-center gap-1"><Button size="sm" variant="ghost" className="h-7" onClick={()=>{setMonth(new Date());setDay(dayKey(new Date()));setFilterDay(false)}}>Hoy</Button><Button variant="outline" size="icon-sm" aria-label="Mes siguiente" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}><ChevronRight/></Button></div></div>
 <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-foreground">{['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=><span key={d}>{d}</span>)}</div>
 <div className="mt-1 grid grid-cols-7 gap-1">{visibleMonthDays(month).map(date=>{const key=dayKey(date);const count=counts.get(key);return <Day key={key} date={date} inMonth={date.getMonth()===month.getMonth()} today={key===dayKey(new Date(now))} selected={filterDay&&day===key} count={count?.[tab]??0} onPick={()=>{setDay(key);setFilterDay(true)}}/>})}</div>
 <p className="mt-1 text-center text-[10px] text-muted-foreground">Número en violeta: {tab==='pending'?'pendientes':'cumplidos'} del día · Elegí una fecha para filtrar · Arrastrá tus pendientes para reprogramar</p>
 </section>
 </div>
 <DragOverlay>{dragged&&<div className="rounded-lg border border-primary bg-card p-2 text-sm shadow-lg">{taskTitle(dragged)}</div>}</DragOverlay>
 </DndContext>
 <TaskEditor open={open} onOpenChange={setOpen} task={editing} day={day} contact={contact}/></section>;
}
function Day({date,selected,count,inMonth,today,onPick}:{date:Date;selected:boolean;count:number;inMonth:boolean;today:boolean;onPick:()=>void}){
 const {setNodeRef,isOver}=useDroppable({id:dayKey(date)});
 return <button type="button" ref={setNodeRef} onClick={onPick} aria-pressed={selected} aria-current={today?'date':undefined} aria-label={date.toLocaleDateString('es-AR')+': '+count+' actividades'} className={'flex h-7 min-w-0 items-center justify-between gap-0.5 rounded border px-1 text-[11px] font-semibold sm:px-2 '+(selected?'border-primary bg-primary text-primary-foreground':isOver?'border-primary bg-primary/20 ring-2 ring-primary':today?'border-primary bg-primary/10 text-primary':inMonth?'border-border bg-muted/30 text-foreground hover:border-primary':'border-border/60 bg-muted/10 text-muted-foreground')}>
 <span>{date.getDate()}</span>{count>0&&<span className={'inline-flex min-w-[17px] items-center justify-center rounded-full px-1 py-0.5 text-[10px] font-bold leading-none tabular-nums '+(selected?'bg-primary-foreground text-primary':count===1?'bg-primary/15 text-primary':count===2?'bg-violet-600 text-white':'bg-violet-800 text-white')}>{count}</span>}
 </button>
}
const dateFormat=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Salta',day:'2-digit',month:'2-digit',year:'numeric'});
const timeFormat=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Salta',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function TaskRow({task,overdue,onEdit,onComplete,sellerName,editable}:{task:AgendaTask;overdue:boolean;onEdit:()=>void;onComplete:()=>void;sellerName?:string;editable:boolean}){
 const {attributes,listeners,setNodeRef,transform,isDragging}=useDraggable({id:task.id,disabled:task.completed||!editable});
 const {accountId,user,canManageMembers}=useAuth();
 const when=new Date(task.starts_at);
 async function openChat(){
  if(!accountId||!user)return;
  try{
   const db=createClient();
   if(task.contact_id){
    let q=db.from("conversations").select("id").eq("account_id",accountId).eq("contact_id",task.contact_id);
    if(!canManageMembers)q=q.eq("assigned_agent_id",user.id);
    const {data,error}=await q.order("last_message_at",{ascending:false,nullsFirst:false}).limit(1);
    if(error)throw error;
    if(data?.length){window.location.assign("/inbox?c="+encodeURIComponent(data[0].id));return;}
   }
   if(editable&&phoneDigits.length>=10){
    const {data,error}=await db.rpc("valle_agenda_target",{p_account:accountId,p_phone:phoneDigits});
    if(error)throw error;
    if(data?.inbox){
     sessionStorage.setItem("wacrm:private-handoff",JSON.stringify({accountId,userId:user.id,inboxId:data.inbox,phone:data.phone}));
     window.location.assign("/private-whatsapp");return;
    }
    if(data?.conversation){window.location.assign("/inbox?c="+encodeURIComponent(data.conversation));return;}
   }
   toast.error("No hay una conversación única disponible para esta actividad.");
  }catch{toast.error("No se pudo abrir la conversación");}
 }
 // Older tasks may have client and phone in the combined notes field.
 // Extract only an unambiguous phone line; keep the original details visible.
 const lines=(task.notes||'').split('\n').map(s=>s.trim()).filter(Boolean);
 const phoneLine=lines.find(s=>/^\+?[\d ()-]{10,22}$/.test(s)&&s.replace(/\D/g,'').length>=10&&s.replace(/\D/g,'').length<=15);
 const phone=task.client_phone||phoneLine||'—';
 const client=task.client_name||(phoneLine&&lines.indexOf(phoneLine)===1?lines[0]:'')||'—';
 // The editor historically stores name, phone and notes in one field.
 // Remove only duplicate identity lines; keep actual notes and original database data.
 const normalizeText=(v:string)=>v.trim().replace(/\s+/g,' ').toLocaleLowerCase('es-AR');
 const phoneDigits=phone.replace(/\D/g,'');
 const details=lines.filter(line=>{
  if(client!=='—'&&normalizeText(line)===normalizeText(client))return false;
  if(phoneDigits&&/^\+?[\d ()-]{10,22}$/.test(line)&&line.replace(/\D/g,'')===phoneDigits)return false;
  return true;
 }).join('\n');
 const kind=TASK_KINDS[task.kind]??'Actividad';
 return <article ref={setNodeRef} style={{transform:transform?'translate('+transform.x+'px,'+transform.y+'px)':undefined,zIndex:isDragging?40:undefined,position:'relative'}} className={'border-b border-border last:border-0 px-2 py-0.5 text-xs '+(overdue?'bg-amber-50/80 dark:bg-amber-950/25':'bg-card')}>
 <div className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-1.5 gap-y-0.5 lg:grid-cols-[40px_minmax(100px,1fr)_minmax(125px,1.2fr)_minmax(105px,.9fr)_82px_44px_76px_26px]">
 <div className="flex items-center gap-1"><button type="button" {...attributes} {...listeners} disabled={task.completed||!editable} className="flex size-5 shrink-0 touch-none items-center justify-center text-muted-foreground disabled:opacity-30" aria-label="Mover actividad"><GripVertical className="size-4"/></button><input aria-label={task.completed?'Marcar pendiente':'Marcar cumplida'} type="checkbox" className="size-3.5 shrink-0 accent-primary" checked={task.completed} disabled={!editable} onChange={onComplete}/></div>
 <div className="min-w-0 break-words"><span className="font-semibold text-primary">{kind}</span>{sellerName&&<span className="block text-[11px] font-semibold text-foreground">{sellerName}</span>}{task.title&&normalizeText(task.title)!==normalizeText(kind)&&<span className="block text-[11px] text-foreground">{task.title}</span>}</div>
 <div className="col-start-2 min-w-0 break-words font-medium lg:col-start-auto">{task.contact_id||phoneDigits.length>=10?<button type="button" onClick={()=>void openChat()} title="Abrir conversación" className="text-left font-semibold text-primary underline underline-offset-2">{client==="—"?"Abrir chat":client}</button>:client}</div>
 <div className="col-start-2 min-w-0 break-all tabular-nums text-foreground lg:col-start-auto crm-phone-display">{displayLocalPhone(phone)}</div>
 <div className="col-start-2 tabular-nums lg:col-start-auto">{dateFormat.format(when)}<span className="ml-2 lg:hidden">{timeFormat.format(when)}</span></div><div className="hidden tabular-nums lg:block">{timeFormat.format(when)}</div>
 <div className="col-start-3 row-start-1 lg:col-start-auto lg:row-start-auto"><span className={'inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold '+(task.completed?'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300':overdue?'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300':'bg-primary/10 text-primary')}>{task.completed?'Cumplida':overdue?'Atrasada':'Pendiente'}</span></div>
 <Button variant="ghost" size="icon-sm" className="col-start-3 row-start-2 size-6 lg:col-start-auto lg:row-start-auto" aria-label="Editar actividad" disabled={!editable} onClick={onEdit}><Pencil className="size-3.5"/></Button>
 {details&&<p className="col-start-2 col-end-4 whitespace-pre-wrap break-words text-[10px] leading-tight text-muted-foreground [overflow-wrap:anywhere] lg:col-end-9">{details}</p>}
 </div></article>
}

// Hide a sixth week only when every day is outside the displayed month.
function visibleMonthDays(month:Date){const days=monthDays(month);return days.slice(35).every(d=>d.getMonth()!==month.getMonth())?days.slice(0,35):days;}
