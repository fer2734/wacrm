"use client";
import {readSharedList} from "@/lib/supabase/shared-list-cache";
import { displayLocalPhone } from '@/lib/whatsapp/phone-utils';
import {loadStageCatalog} from "@/lib/inbox/stage-catalog";
const displayPhone = displayLocalPhone;
import {useContactAliases} from "@/hooks/use-contact-aliases";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { fetchAllInChunks, fetchAllPages } from "@/lib/supabase/paged-query";
import { matchesSalesFilters } from "@/lib/inbox/sales-filters";
import {
  CONVERSATION_SELECT,
  matchesContactFilters,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import { cn } from "@/lib/utils";
import type { Conversation, Tag } from "@/types";
import { Search, ChevronDown, X, Archive, ArchiveRestore, Copy, ListFilter } from "lucide-react";
import {messagePreview} from "@/lib/whatsapp-display";
import {ChatListContent,ChatListStage,CHAT_LIST_ROW_CLASS,ChatListReview} from "@/components/inbox/chat-list-content";
import {useContactActivity,mostRecent,type ContactActivity} from "@/lib/inbox/contact-activity";
import {TaskEditor} from "@/components/agenda/task-editor";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConversationStage } from "./conversation-stage";
import { ContactForm } from "@/components/contacts/contact-form";
import { useCan } from "@/hooks/use-can";
import { needsStageReview, STAGE_REVIEW_NOTICE_MS } from "@/lib/flows/stage-review";
import { useRouter } from "next/navigation";
import { ScrollArea } from "@/components/ui/scroll-area";

interface ConversationListProps {
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  /**
   * Increment to force the fetch effect below to refire. The parent
   * bumps this on realtime reconnect / tab visibility → visible so the
   * list catches up on any events sent while the WS was disconnected
   * or the tab was throttled. Optional so existing callers keep working.
   */
  resyncToken?: number;
  paused?: boolean;
}




interface SalesStageLabel {
  id: string;
  name: string;
  color: string;
  reviewedAt?: string | null;
}

export function ConversationList({
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
  paused = false,
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");
  const {aliases}=useContactAliases();
  const {user, accountId, canManageMembers, accountRole} = useAuth();
  const [stageFilter, setStageFilter] = useState("all");
  const [assigneeFilter, setAssigneeFilter] = useState("all");
  const [stageOptions, setStageOptions] = useState<SalesStageLabel[]>([]);
  const [stageReady, setStageReady] = useState(false);
  const [stageError, setStageError] = useState(false);
  const [assigneeNames, setAssigneeNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (paused || !canManageMembers || !accountId) return;
    let cancelled = false;
    const load = async () => {
      const {data, error} = await createClient().from('profiles').select('user_id,full_name').eq('account_id',accountId).in('account_role',['owner','admin','agent']);
      if (!cancelled && !error) setAssigneeNames(Object.fromEntries((data ?? []).map(p => [p.user_id, p.full_name?.trim() || 'Asesor'])));
    };
    void load();
    return () => { cancelled = true; };
  }, [canManageMembers, accountId, resyncToken, paused]);
  const router = useRouter();
  const canSend = useCan("send-messages");
  const [newContactOpen, setNewContactOpen] = useState(false);
  const [archivedIds, setArchivedIds] = useState<Set<string>>(new Set());
  const [archivesLoaded, setArchivesLoaded] = useState(false);
  const [showArchives, setShowArchives] = useState(false);
  const [menuConversation, setMenuConversation] = useState<Conversation | null>(null);
  const [agendaContact,setAgendaContact]=useState<{id:string;name?:string|null;phone?:string|null}|null>(null);
  const activity=useContactActivity(conversations.map(c=>c.id),accountId&&user?.id?accountId+":"+user.id:"",!paused);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [privateChoices,setPrivateChoices]=useState<{id:string;name:string;linked_number:string|null}[]>([]);
  const [privateLoading,setPrivateLoading]=useState(false);
  useEffect(()=>{setPrivateChoices([]);},[menuConversation?.id]);
  function goPrivate(inboxId:string){
    const phone=menuConversation?.contact?.phone?.replace(/\D/g,"")||"";
    if(!user?.id||!accountId||menuConversation?.assigned_agent_id!==user.id||!/^\d{10,15}$/.test(phone))return;
    try{sessionStorage.setItem("wacrm:private-handoff",JSON.stringify({accountId,userId:user.id,inboxId,phone}));}
    catch{toast.error("No se pudo abrir la bandeja privada");return;}
    setMenuConversation(null);router.push("/private-whatsapp");
  }
  async function choosePrivate(){
    if(!user?.id||!accountId||menuConversation?.assigned_agent_id!==user.id||privateLoading)return;
    setPrivateLoading(true);
    try{const {data,error}=await createClient().from("private_wa_inboxes").select("id,name,linked_number").eq("account_id",accountId).eq("user_id",user.id).order("created_at");
      if(error)throw error;
      const choices=(data??[]).filter(i=>!!i.linked_number);
      if(!choices.length){toast.error("Primero vinculá tu WhatsApp privado");return;}
      if(choices.length===1)goPrivate(choices[0].id);else setPrivateChoices(choices);
    }catch{toast.error("No se pudieron consultar tus bandejas privadas");}finally{setPrivateLoading(false);}
  }

  const assignmentsKey=useMemo(()=>conversations.map(c=>c.id+":"+(c.assigned_at??"")).sort().join(","),[conversations]);
  useEffect(() => {
    if (paused || !user?.id || !accountId) return;
    let cancelled = false;
    const controller=new AbortController();
    void createClient().from("conversation_archives").select("conversation_id")
      .eq("user_id", user.id).eq("account_id",accountId).abortSignal(controller.signal).then(({data,error}) => {
        if(cancelled) return;
        if(error) toast.error("No se pudieron cargar los chats archivados");
        else setArchivedIds(new Set((data ?? []).map(row => row.conversation_id)));
        setArchivesLoaded(true);
      });
    return () => { cancelled = true; controller.abort(); };
  }, [user?.id, accountId, assignmentsKey, paused]);

  const changeArchived = useCallback(async (conv: Conversation, archive: boolean) => {
    if (!user?.id || !accountId || archiveBusy) return;
    setArchiveBusy(true);
    const supabase = createClient();
    const result = archive
      ? await supabase.from("conversation_archives").insert({ account_id:accountId, user_id:user.id, conversation_id:conv.id })
      : await supabase.from("conversation_archives").delete().eq("user_id",user.id).eq("conversation_id",conv.id);
    setArchiveBusy(false);
    if(result.error && !(archive && result.error.code === "23505")){ console.error("[conversation-archives]", result.error.code, result.error.message); toast.error(archive ? "No se pudo archivar" : "No se pudo desarchivar");return; }
    setArchivedIds(prev => {const next=new Set(prev);if(archive) next.add(conv.id);else next.delete(conv.id);return next;});
    window.dispatchEvent(new Event("wacrm:conversation-archive-changed"));
    setMenuConversation(null);
    toast.success(archive ? "Chat archivado" : "Chat recuperado");
  }, [user?.id,accountId,archiveBusy]);

  const [search, setSearch] = useState("");
  const searchQuery = search.trim().toLowerCase();
  const summarySearchKey =
    accountId && user?.id && accountRole && searchQuery.length >= 2 && searchQuery.length <= 200
      ? JSON.stringify([accountId, user.id, accountRole, searchQuery])
      : "";
  const [summarySearch, setSummarySearch] = useState<{
    key: string;
    ids: Set<string>;
    error: boolean;
  } | null>(null);
  const summaryMatches = summarySearchKey && summarySearch?.key === summarySearchKey
    ? summarySearch : null;

  // Search only on demand. Preserve the instant local results and cancel
  // obsolete queries when the advisor changes the text or leaves the inbox.
  useEffect(() => {
    if (paused || !summarySearchKey || !accountId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data, error } = await createClient()
          .rpc("search_conversation_bot_summary", { p_account_id: accountId, p_query: searchQuery })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error) throw error;
        const ids = Array.isArray(data) ? data.filter((id): id is string => typeof id === "string") : [];
        setSummarySearch({ key: summarySearchKey, ids: new Set(ids), error: false });
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Could not search bot summary:", error);
        setSummarySearch({ key: summarySearchKey, ids: new Set(), error: true });
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [paused, summarySearchKey, accountId, searchQuery, resyncToken]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if(paused)return;
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [paused]);
  const [loading, setLoading] = useState(true);

  // Sales stages are persisted on the opportunity (deals.stage_id), not
  // on a device. Fetch them in bulk so every visible chat has one label.
  const [reviewOnly,setReviewOnly]=useState(false);
  const [reviewSummaryOpen,setReviewSummaryOpen]=useState(false);
  const reviewNoticeAt=useRef(0);
  const [salesStages, setSalesStages] = useState<Record<string, SalesStageLabel>>({});
  const seededStages=useRef("");
  const conversationIdsKey = useMemo(
    () => conversations.map((conversation) => conversation.id).sort().join(","),
    [conversations]
  );

  useEffect(() => {
    if (paused || !accountId || !user?.id) return;
    const supabase = createClient();
    const controller=new AbortController();
    const conversationIds = conversationIdsKey ? conversationIdsKey.split(",") : [];
    let cancelled = false;
    let request = 0;
    let pending = false;
    let rerun = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let failures=0,lastStarted=0;

    const refreshSalesStages = async () => {
      if (pending) { rerun = true; return; }
      pending = true;lastStarted=Date.now();
      const version = ++request;
      try {
        const [deals, stages] = await Promise.all([
          fetchAllInChunks<{conversation_id:string|null;stage_id:string;stage_reviewed_at:string|null},string>(
            conversationIds,
            (ids,from,to) => supabase.from("deals")
              .select("conversation_id,stage_id,created_at,stage_reviewed_at")
              .eq("account_id",accountId).in("conversation_id",ids)
              .order("created_at").order("id").range(from,to).abortSignal(controller.signal)
          ),
          loadStageCatalog(accountId,user.id)
        ]);
        if (cancelled || version !== request) return;
        const stagesById = new Map(stages.map(item=>[item.id,item]));
        const next: Record<string, SalesStageLabel> = {};
        for (const deal of deals) {
          if (!deal.conversation_id || next[deal.conversation_id]) continue;
          const stage = stagesById.get(deal.stage_id);
          if (stage) next[deal.conversation_id] = {...stage,reviewedAt:deal.stage_reviewed_at};
        }
        setSalesStages(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
        setStageOptions(previous => JSON.stringify(previous) === JSON.stringify(stages) ? previous : stages);
        setStageReady(true);
        setStageError(false);failures=0;
      } catch (error) {
        if (cancelled || version !== request) return;
        console.error("Failed to load conversation sales stages",error);
        setStageError(true);failures++;
      } finally {
        pending = false;
        if (rerun && !cancelled) { rerun = false; refresh(); }
      }
    };

    const refresh = () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => { setNow(Date.now()); void refreshSalesStages(); }, Math.max(900, 5000-(Date.now()-lastStarted),failures?Math.min(60000,2000*2**Math.min(5,failures)):0));
    };
    if(seededStages.current!==accountId+":"+user.id+":"+conversationIdsKey)refresh();
    // The active conversation stage dispatches this event after a save.
    window.addEventListener("wacrm:sales-stage-changed", refresh);
    document.addEventListener("visibilitychange", refresh);
    // Deals/history already emit authorized private broadcast invalidations.
    // A second Postgres Changes subscription and frequent full scans are unnecessary.
    const changed=(event:Event)=>{const t=(event as CustomEvent).detail?.table;if(["*","deals","contact_stage_history","pipeline_stages"].includes(t))refresh();};
    window.addEventListener("wacrm:cache-change",changed);
    const timer = window.setInterval(refresh, 120_000);
    return () => {
      cancelled = true;
      controller.abort();
      if (debounce) clearTimeout(debounce);
      window.clearInterval(timer);
      window.removeEventListener("wacrm:sales-stage-changed", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("wacrm:cache-change",changed);
    };
  }, [conversationIdsKey,accountId,user?.id,paused]);

  // Contact-based filters (issue #272). Tags use OR logic (a conversation
  // matches if its contact carries any selected tag), consistent with
  // Broadcast audience filtering. Company is an exact match on the field.
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);

  // Keep the latest callback in a ref so the fetch effect below can
  // have a stable, empty-dep identity. Previously the fetch useCallback
  // depended on `onConversationsLoaded`, which depends on the parent's
  // `deepLinkConvId` — so every URL change (including one the parent
  // triggered via router.replace after a click) caused a fresh
  // conversations fetch. That extra refetch was the trigger for the
  // deep-link auto-select running a second time and wiping the active
  // thread's messages.
  // Mutation lives in an effect (not render) per React 19's refs rule;
  // the fetch runs once on mount so it's fine to read the slightly
  // older value — the very next render updates the ref for any
  // subsequent async completion.
  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
  });

  useEffect(() => {
    if(paused)return;
    const supabase = createClient();
    let cancelled = false;
    const controller = new AbortController();

    (async () => {
      if (!accountId || !user?.id || !accountRole) return;
      try {
        // Load the authorized rows directly. The delta RPC used to block the entire
        // inbox while serializing and hashing every row, even on a warm cache.
        // Stage labels are loaded separately by the existing realtime stage effect.
        const authorized=()=>{let q=supabase.from("conversations").select(CONVERSATION_SELECT).eq("account_id",accountId);if(accountRole==="agent")q=q.eq("assigned_agent_id",user.id);return q;};
        const read=()=>readSharedList<Conversation>({table:"conversations",key:"all",identity:accountId+":"+user.id,id:r=>r.id,sort:(a,b)=>(b.inbox_activity_at||"").localeCompare(a.inbox_activity_at||"")||a.id.localeCompare(b.id),signal:controller.signal,
          full:async()=>{const result:Conversation[]=[];const size=500;for(let offset=0;;offset+=size){const {data,error}=await authorized().order("inbox_activity_at",{ascending:false,nullsFirst:false}).order("id").range(offset,offset+size-1).abortSignal(controller.signal);if(error)throw error;result.push(...normalizeConversations(data??[]));if(!data||data.length<size)break;}return result;},
          delta:async ids=>{const {data,error}=await authorized().in("id",ids).abortSignal(controller.signal);if(error)throw error;return normalizeConversations(data??[]);}
        });
        let rows:Conversation[];
        try{rows=await read();}catch(error){
          if(controller.signal.aborted)throw error;
          const code=typeof error==="object"&&error!==null&&"code" in error?String(error.code):"";
          if(code&&!["57014","PGRST003","PGRST000","PGRST001","PGRST002"].includes(code))throw error;
          await new Promise<void>(resolve=>setTimeout(resolve,3000+Math.random()*2000));
          if(cancelled)return;rows=await read();
        }
        if(cancelled)return;
        onConversationsLoadedRef.current(rows);
        setLoading(false);
      } catch(error) {
        if(cancelled)return;
        console.error("Failed to fetch conversations:",error);
        toast.error("No se pudieron actualizar las conversaciones. Volvé a intentar.");
      }
      setLoading(false);
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
    // `resyncToken` is included so the parent can force a refetch when
    // the realtime channel reconnects or the tab regains focus — catches
    // up on any events sent while the WS was disconnected or throttled.
  }, [resyncToken,accountId,accountRole,user?.id,paused]);

  // Tag definitions for the filter picker — loaded once so labels/colours
  // stay stable regardless of which conversations happen to be loaded.
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("tags").select("*").order("name");
      if (!cancelled && data) setTags(data as Tag[]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Company options are derived from the loaded conversations — there's no
  // separate companies table, and only companies with a live conversation
  // are worth offering as an inbox filter.
  const companies = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      const co = c.contact?.company?.trim();
      if (co) set.add(co);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conversations]);

  const tagsById = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const t of tags) m.set(t.id, t);
    return m;
  }, [tags]);

  const reviewIds=useMemo(()=>new Set(conversations.filter(conv=>archivesLoaded && canSend && !!conv.assigned_agent_id && (canManageMembers||conv.assigned_agent_id===user?.id) && needsStageReview(salesStages[conv.id]?.name,salesStages[conv.id]?.reviewedAt,now,archivedIds.has(conv.id))).map(conv=>conv.id)),[conversations,canSend,canManageMembers,user?.id,salesStages,now,archivedIds,archivesLoaded]);
  const reviewCount=reviewIds.size;
  useEffect(()=>{
    if(paused||!stageReady||stageError||!archivesLoaded||!user?.id||!accountId||reviewIds.size===0||document.visibilityState!=="visible")return;
    const key="wacrm:stage-review-notice:"+accountId+":"+user.id;
    let last=reviewNoticeAt.current;
    try{last=Math.max(last,Number(localStorage.getItem(key))||0);}catch{}
    if(now-last<STAGE_REVIEW_NOTICE_MS)return;
    reviewNoticeAt.current=now;
    try{localStorage.setItem(key,String(now));}catch{}
    setReviewSummaryOpen(true);
  },[stageReady,stageError,archivesLoaded,user?.id,accountId,reviewIds.size,now,paused]);
  function showReviewList(){
    setShowArchives(false);setReviewOnly(true);setStageFilter("all");setAssigneeFilter("all");
    setSearch("");setSelectedTagIds([]);setSelectedCompany(null);setReviewSummaryOpen(false);
  }
  const filtered = useMemo(() => {
    let result = conversations;
    if(accountRole==="agent") result=result.filter(c=>c.assigned_agent_id===user?.id);
    result=result.filter(c=>matchesSalesFilters(salesStages[c.id]?.id,c.assigned_agent_id,stageFilter,canManageMembers?assigneeFilter:"all"));

    // Contact-based filters (tags via OR logic, exact company match).
    if (selectedTagIds.length > 0 || selectedCompany !== null) {
      result = result.filter((c) =>
        matchesContactFilters(c, {
          tagIds: selectedTagIds,
          company: selectedCompany,
        })
      );
    }

    if (searchQuery) {
      const q = searchQuery;
      result = result.filter((c) => {
        const name = ((c.contact?.id && aliases[c.contact.id]) || c.contact?.name || "").toLowerCase();
        const phone = c.contact?.phone?.toLowerCase() ?? "";
        const lastMsg = c.last_message_text?.toLowerCase() ?? "";
        return name.includes(q) || phone.includes(q) || lastMsg.includes(q) || !!summaryMatches?.ids.has(c.id);
      });
    }

    return result.filter(conv => (showArchives ? archivedIds.has(conv.id) : !archivedIds.has(conv.id)) && (showArchives || !reviewOnly || reviewIds.has(conv.id))).sort((a,b)=>activityMillis(b)-activityMillis(a)||a.id.localeCompare(b.id));
  }, [conversations, searchQuery, summaryMatches, selectedTagIds, selectedCompany, aliases, archivedIds, showArchives,reviewOnly,reviewIds,accountRole,user?.id,salesStages,stageFilter,assigneeFilter,canManageMembers]);

  const toggleTag = useCallback((id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  }, []);

  const clearContactFilters = useCallback(() => {
    setSelectedTagIds([]);
    setSelectedCompany(null);
  }, []);

  const hasContactFilters = selectedTagIds.length > 0 || selectedCompany !== null;

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    []
  );

  const handleSelect = useCallback(
    (conv: Conversation) => {
      onSelect(conv);
    },
    [onSelect]
  );

  return (
    // w-full on mobile so the list occupies the whole viewport when it's
    // the single pane showing; fixed 320px on desktop where it shares the
    // row with the thread + contact sidebar.
    <div className="flex h-full w-full flex-col border-r border-border bg-card">
      <Dialog open={reviewSummaryOpen} onOpenChange={setReviewSummaryOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-sm">
          <DialogHeader><DialogTitle>Estados pendientes de actualización</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2"><span aria-hidden="true" className="crm-review-heartbeat size-3 rounded-full bg-amber-500"/><strong className="text-2xl tabular-nums">{reviewIds.size}</strong><span>{reviewIds.size===1?"cliente pendiente":"clientes pendientes"}</span></div>
            <p className="text-muted-foreground">Solo se incluyen chats activos con 48 horas o más sin revisar su etapa. Actualizá o confirmá el estado; el aviso de pendientes se repite cada 48 horas.</p>
            {reviewCount>0&&<button type="button" className="w-full rounded-md bg-primary px-3 py-2 font-semibold text-primary-foreground" onClick={showReviewList}>Revisar chats ({reviewCount})</button>}
            <button type="button" className="w-full rounded-md border px-3 py-2 text-muted-foreground" onClick={()=>setReviewSummaryOpen(false)}>Cerrar por ahora</button>
          </div>
        </DialogContent>
      </Dialog>
      {/* Search + Filter */}
      <div className="space-y-2 border-b border-border p-3">
        {canSend && <div className="flex gap-2"><button type="button" className="flex-1 rounded-lg bg-primary px-2 py-2 text-xs font-semibold text-primary-foreground" onClick={() => router.push("/contacts")}>+ Nueva conversación</button><button type="button" className="flex-1 rounded-lg border px-2 py-2 text-xs font-semibold" onClick={() => setNewContactOpen(true)}>+ Contacto</button></div>}
        <ContactForm open={newContactOpen} onOpenChange={setNewContactOpen} onSaved={() => router.push("/contacts")} onViewExisting={() => router.push("/contacts")} />
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={handleSearchChange}
            placeholder="Nombre, teléfono o resumen BOT"
            aria-label="Buscar conversaciones y resumen del bot"
            className="border-border bg-muted pl-9 pr-10 text-sm text-foreground placeholder-muted-foreground focus:border-primary/50"
          />
          {search && <button type="button" aria-label="Limpiar búsqueda" title="Limpiar búsqueda" onClick={()=>setSearch("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-7 items-center justify-center rounded-full bg-muted-foreground/15 text-muted-foreground hover:bg-muted-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"><X className="size-4" aria-hidden="true"/></button>}
        </div>
        {summarySearchKey && !summaryMatches && <p role="status" className="text-[11px] text-muted-foreground">Buscando en resumen del BOT…</p>}
        {summaryMatches?.error && <p role="status" className="text-[11px] text-destructive">No se pudo buscar en el resumen del BOT. Los resultados básicos siguen disponibles.</p>}

        <div className="flex min-w-0 items-center gap-1.5">
          <ListFilter className={cn("size-4 shrink-0",stageFilter!=="all"||(canManageMembers&&assigneeFilter!=="all")?"text-primary":"text-muted-foreground")} aria-hidden="true"/>
          <select aria-label="Filtrar por etapa" title="Etapa comercial" value={stageFilter} onChange={e=>setStageFilter(e.target.value)} disabled={!stageReady} className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-1.5 text-xs text-foreground">
            <option value="all">Todas las etapas</option>
            <option value="none">Sin etapa</option>
            {stageOptions.map(stage=><option key={stage.id} value={stage.id}>{stage.name}</option>)}
          </select>
          {canManageMembers&&<select aria-label="Filtrar por asesor" title="Asesor asignado" value={assigneeFilter} onChange={e=>setAssigneeFilter(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-1.5 text-xs text-foreground">
            <option value="all">Todos los asesores</option>
            <option value="none">Sin asignar</option>
            {Object.entries(assigneeNames).sort((a,b)=>a[1].localeCompare(b[1],"es")).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select>}
          {(stageFilter!=="all"||(canManageMembers&&assigneeFilter!=="all"))&&<button type="button" onClick={()=>{setStageFilter("all");setAssigneeFilter("all");}} title="Limpiar filtros comerciales" aria-label="Limpiar filtros comerciales" className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground"><X className="size-4"/></button>}
        </div>
        {stageError&&<p role="status" className="text-[11px] text-muted-foreground">No se pudieron actualizar las etapas.</p>}
        
        <div className="flex flex-wrap items-center gap-1">
          {!showArchives&&archivesLoaded&&canSend&&stageReady&&<button type="button" onClick={()=>setReviewSummaryOpen(true)} className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 px-2 py-1 text-xs font-semibold">{reviewIds.size>0&&<span aria-hidden="true" className="crm-review-heartbeat size-2 shrink-0 rounded-full bg-amber-500"/>}Pendientes ({reviewIds.size})</button>}
          {!showArchives&&reviewOnly&&<button type="button" aria-pressed={true} onClick={()=>setReviewOnly(false)} className="rounded-md border border-amber-500 bg-amber-500/15 px-2 py-1 text-xs font-medium">Revisar ({reviewCount}) · Quitar filtro</button>}
          <button type="button" onClick={() => {setReviewOnly(false);setShowArchives(x => !x);}}
            aria-pressed={showArchives}
            className={cn("inline-flex min-h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold",showArchives ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-foreground hover:bg-muted")}>
            {showArchives ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
            {showArchives ? "Volver a chats" : "Archivados"}
            {!showArchives && archivedIds.size > 0 && <span className="rounded-full bg-muted px-1.5 text-[10px]">{archivedIds.size}</span>}
          </button>
          {tags.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedTagIds.length > 0
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t("tags")}
                {selectedTagIds.length > 0 && (
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                    {selectedTagIds.length}
                  </span>
                )}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                {tags.map((t) => (
                  <DropdownMenuCheckboxItem
                    key={t.id}
                    checked={selectedTagIds.includes(t.id)}
                    onCheckedChange={() => toggleTag(t.id)}
                    className="text-sm text-popover-foreground"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {companies.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex max-w-40 items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedCompany
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">{selectedCompany ?? t("company")}</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                <DropdownMenuItem
                  onClick={() => setSelectedCompany(null)}
                  className={cn(
                    "text-sm",
                    selectedCompany === null
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {t("allCompanies")}
                </DropdownMenuItem>
                {companies.map((co) => (
                  <DropdownMenuItem
                    key={co}
                    onClick={() => setSelectedCompany(co)}
                    className={cn(
                      "text-sm",
                      selectedCompany === co
                        ? "text-primary"
                        : "text-popover-foreground"
                    )}
                  >
                    <span className="truncate">{co}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {hasContactFilters && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedTagIds.map((id) => {
              const tag = tagsById.get(id);
              return (
                <button
                  key={id}
                  onClick={() => toggleTag(id)}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag?.color ?? "var(--muted-foreground)" }}
                  />
                  <span className="max-w-24 truncate">{tag?.name ?? t("tags")}</span>
                  <X className="h-3 w-3" />
                </button>
              );
            })}
            {selectedCompany && (
              <button
                onClick={() => setSelectedCompany(null)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
              >
                <span className="max-w-24 truncate">{selectedCompany}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              onClick={clearContactFilters}
              className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {t("clearAll")}
            </button>
          </div>
        )}
      </div>

      {/* Conversation Items.
          `min-h-0` is load-bearing: a flex child defaults to
          min-height:auto, so without it this ScrollArea grows to fit
          every conversation instead of shrinking to the remaining
          space — the list then overflows and gets clipped by the
          parent's overflow-hidden with no scrollbar (issue #229). */}
      <div className="shrink-0 border-b border-border px-3 py-1.5 text-xs font-medium text-muted-foreground">{loading || !archivesLoaded ? "Cargando conversaciones…" : <><span className="font-semibold tabular-nums text-foreground">{filtered.length.toLocaleString("es-AR")}</span> {filtered.length===1?"conversación":"conversaciones"}</>}</div>
      <ScrollArea className="min-h-0 flex-1">
        {loading || !archivesLoaded ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">{summarySearchKey && !summaryMatches ? "Buscando coincidencias…" : searchQuery && summaryMatches?.error ? "No se encontraron coincidencias básicas." : searchQuery ? "No se encontraron coincidencias." : stageFilter!=="all"||(canManageMembers&&assigneeFilter!=="all") ? "No hay conversaciones que coincidan con los filtros." : showArchives ? "No hay chats archivados" : t("noConversations")}</p>
          </div>
        ) : (
          <div className="flex flex-col">
            {filtered.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                salesStage={salesStages[conv.id]}
                contactActivity={activity[conv.id]}
                reviewDue={reviewIds.has(conv.id)}
                assigneeName={canManageMembers ? (conv.assigned_agent_id ? assigneeNames[conv.assigned_agent_id] || 'Asesor asignado' : 'Sin asignar') : undefined}
                isActive={conv.id === activeConversationId}
                onSelect={handleSelect}
                onLongPress={setMenuConversation}
                isArchived={archivedIds.has(conv.id)}
                t={t}
              />
            ))}
          </div>
        )}
      </ScrollArea>
      <TaskEditor open={!!agendaContact} onOpenChange={v=>{if(!v)setAgendaContact(null)}} contact={agendaContact}/>
      <Dialog open={!!menuConversation} onOpenChange={open => {if(!open) setMenuConversation(null);}}>
        <DialogContent className="max-w-xs p-4">
          <DialogHeader><DialogTitle>Opciones del chat</DialogTitle></DialogHeader>
          <p className="truncate text-sm font-medium text-foreground">{displayPhone(menuConversation?.contact?.name || menuConversation?.contact?.phone) || "Cliente"}</p>
          {menuConversation?.contact&&menuConversation.assigned_agent_id===user?.id&&<button type="button" className="rounded-md border px-3 py-2 text-xs" onClick={()=>{const c=menuConversation?.contact;if(!c)return;setAgendaContact({id:c.id,name:c.name,phone:c.phone});setMenuConversation(null);}}>Agendar seguimiento</button>}
          {menuConversation && canSend && <ConversationStage key={"menu-"+menuConversation.id} conversationId={menuConversation.id} reviewEnabled={false}/>}
          {canSend&&user?.id&&menuConversation?.assigned_agent_id===user.id&&/^\d{10,15}$/.test(menuConversation?.contact?.phone?.replace(/\D/g,"")||"")&&<div className="space-y-1">
            <button type="button" disabled={privateLoading} className="min-h-11 w-full rounded-lg border border-primary/30 px-3 text-sm font-semibold text-primary hover:bg-muted disabled:opacity-50" onClick={()=>void choosePrivate()}>{privateLoading?"Cargando tus WhatsApp…":"Abrir en WhatsApp privado"}</button>
            {privateChoices.length>1&&<div className="space-y-1"><p className="text-xs text-muted-foreground">Elegí desde qué número responder:</p>{privateChoices.map(i=><button key={i.id} type="button" className="block w-full rounded border px-2 py-2 text-left text-xs hover:bg-muted" onClick={()=>goPrivate(i.id)}>{i.name} · +{i.linked_number}</button>)}</div>}
          </div>}
          {menuConversation?.contact?.phone && <button type="button" className="rounded border p-2 text-xs" onClick={()=>void navigator.clipboard.writeText(displayPhone(menuConversation.contact?.phone)).then(()=>toast.success("Teléfono copiado")).catch(()=>toast.error("No se pudo copiar"))}>Copiar teléfono</button>}
          <button type="button" disabled={archiveBusy}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            onClick={() => {if(menuConversation) void changeArchived(menuConversation,!archivedIds.has(menuConversation.id));}}>
            {menuConversation && archivedIds.has(menuConversation.id) ? <ArchiveRestore className="size-5 text-primary"/> : <Archive className="size-5 text-primary"/>}
            {menuConversation && archivedIds.has(menuConversation.id) ? "Desarchivar conversación" : "Archivar conversación"}
          </button>
          <p className="text-xs text-muted-foreground">Los mensajes no se eliminan; solo se oculta este chat de tu lista.</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface ConversationItemProps {
  conversation: Conversation;
  salesStage?: SalesStageLabel;
  contactActivity?: ContactActivity;
  reviewDue?: boolean;
  assigneeName?: string;
  isActive: boolean;
  onSelect: (conversation: Conversation) => void;
  onLongPress: (conversation: Conversation) => void;
  isArchived: boolean;
  t: ReturnType<typeof useTranslations>;
}

function ConversationItem({
  conversation,
  salesStage,
  contactActivity,
  reviewDue,
  assigneeName,
  isActive,
  onSelect,
  onLongPress,
  isArchived,
  t,
}: ConversationItemProps) {
  const {aliases}=useContactAliases();
  const contact = conversation.contact;
  const displayName = displayPhone((contact?.id && aliases[contact.id]) || contact?.name || contact?.phone) || t("unknown");

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consumedRef = useRef(false);
  const origin=useRef({x:0,y:0});
  const number=displayPhone(contact?.phone);
  const clearPress = useCallback(() => {if(timerRef.current) clearTimeout(timerRef.current);timerRef.current=null;},[]);
  useEffect(() => () => clearPress(),[clearPress]);
  const startPress = useCallback(() => {
    clearPress();
    consumedRef.current=false;
    timerRef.current=setTimeout(() => {consumedRef.current=true;onLongPress(conversation);},550);
  },[clearPress,onLongPress,conversation]);
  const handleClick = useCallback(() => {
    if(consumedRef.current){consumedRef.current=false;return;}
    onSelect(conversation);
  }, [onSelect, conversation]);

  const privateDerivation=!!conversation.assigned_at&&conversation.private_derivation_at===conversation.assigned_at;
  const lastMessageAt=mostRecent(conversation.last_message_at,contactActivity?.last_message_at);

  return (
    <div role="button" tabIndex={0}
      onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();handleClick();}}}
      onClick={handleClick}
      onPointerDown={e => {if(e.pointerType === "touch" || e.pointerType === "pen"){origin.current={x:e.clientX,y:e.clientY};startPress();}}}
      onPointerMove={e=>{if(Math.hypot(e.clientX-origin.current.x,e.clientY-origin.current.y)>10)clearPress();}}
      onPointerUp={clearPress}
      onPointerCancel={clearPress}
      onPointerLeave={clearPress}
      onContextMenu={e => {e.preventDefault();clearPress();consumedRef.current=true;onLongPress(conversation);}}
      aria-label={`Chat de ${displayName}; mantené presionado para ${isArchived ? "desarchivar" : "archivar"}`}
      className={cn(
        "crm-inbox-row "+CHAT_LIST_ROW_CLASS,
        isActive && "crm-inbox-selected"
      )}
    >
      <ChatListContent name={displayName} phone={number} avatarUrl={contact?.avatar_url} preview={messagePreview(conversation.last_message_text ?? null)||t("noMessagesYet")} unread={conversation.unread_count}
        messageAt={lastMessageAt} stageAt={salesStage?.name&&salesStage.name!=="Sin estado"?salesStage.reviewedAt:null} agendaAt={contactActivity?.next_followup_at}
        nameExtra={privateDerivation&&<span className="shrink-0 text-[10px] font-semibold text-primary">Derivado</span>}>
        <ChatListStage name={salesStage?.name??"Sin estado"}/>
        {assigneeName&&<span className="max-w-full truncate rounded border border-border px-1.5 py-0.5 text-[10px] font-medium" title={assigneeName}>{assigneeName}</span>}
        {!assigneeName&&!conversation.assigned_agent_id&&conversation.status!=="closed"&&<span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">{t("filterUnassigned")}</span>}
        {reviewDue&&<ChatListReview/>}
      </ChatListContent>
    </div>
  );
}

function stampMillis(value?:string|null){const n=value?Date.parse(value):0;return Number.isFinite(n)?n:0;}
function activityMillis(c:Conversation){return Math.max(stampMillis(c.assigned_at),stampMillis(c.last_message_at),stampMillis(c.created_at));}
