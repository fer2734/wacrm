"use client";
import {clearNavigationCache,invalidateNavigationCache} from "@/lib/supabase/navigation-cache";

import { Suspense, useState, useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import {
  CONVERSATION_SELECT,
  normalizeConversation,
} from "@/lib/inbox/conversations";
import type { Conversation, Message, Contact, ConversationStatus } from "@/types";
import { useRealtime } from "@/hooks/use-realtime";
import { ConversationList } from "@/components/inbox/conversation-list";
import { MessageThread } from "@/components/inbox/message-thread";
import { ContactSidebar } from "@/components/inbox/contact-sidebar";
import { useAuth } from "@/hooks/use-auth";
import { toast } from "sonner";
import { WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  applyMessageUpdate,
  applyRealtimeInsert,
  mergeFetchedPage,
  prependOlderMessages,
} from "@/lib/inbox/optimistic-messages";

// Remembers the agent's show/hide choice for the desktop contact panel
// across reloads and sessions (device-scoped, like the theme prefs).
const CONTACT_PANEL_STORAGE_KEY = "wacrm:inbox:contact-panel-open";
const PANE_WIDTH_KEY = "wacrm:inbox:pane-widths";
const clampWidth = (value:number,min:number,max:number)=>Math.max(min,Math.min(value,max));
type PaneSide = "list"|"details";
type PaneWidths = {list:number;details:number};
const DEFAULT_WIDTHS:PaneWidths={list:300,details:280};
function PaneDivider({side,width,min,max,onResize}:{side:PaneSide;width:number;min:number;max:number;onResize:(value:number)=>void}){
  const drag=useRef<{x:number;width:number}|null>(null);
  const sign=side==="list"?1:-1;
  const finish=(e:ReactPointerEvent<HTMLDivElement>)=>{drag.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);};
  return <div role="separator" aria-label={side==="list"?"Ajustar ancho de conversaciones":"Ajustar ancho de detalles"} aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={width} tabIndex={0}
    title="Arrastrá para ajustar el ancho · doble clic para restablecer"
    className="group relative z-10 hidden h-full w-1.5 shrink-0 cursor-col-resize touch-none select-none bg-border outline-none hover:bg-primary/50 focus-visible:bg-primary lg:block"
    onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();drag.current={x:e.clientX,width};e.currentTarget.setPointerCapture(e.pointerId);}}
    onPointerMove={e=>{if(drag.current)onResize(drag.current.width+(e.clientX-drag.current.x)*sign);}}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={()=>{drag.current=null;}}
    onDoubleClick={()=>onResize(DEFAULT_WIDTHS[side])}
    onKeyDown={e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();onResize(width+(e.key==="ArrowRight"?1:-1)*sign*16);}else if(e.key==="Home"||e.key==="End"){e.preventDefault();onResize(e.key==="Home"?min:max);}}}
  ><span className="pointer-events-none absolute top-1/2 left-1/2 h-10 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded bg-muted-foreground/50 group-hover:bg-primary"/></div>;
}

// `useSearchParams` (the `?c=<id>` deep link below) requires a Suspense
// boundary or the production build bails to CSR and errors out. Thin
// wrapper supplies it; the inner component holds all the inbox state.
export default function InboxPage() {
  return (
    <Suspense fallback={null}>
      <InboxPageInner />
    </Suspense>
  );
}

function InboxPageInner() {
  const t = useTranslations("Inbox.page");
  const { user, isAgent } = useAuth();
  const searchParams = useSearchParams();
  /**
   * `?c=<id>` deep-link support. Used when landing here from the
   * dashboard's recent-conversations list so the right thread opens
   * automatically instead of showing the empty center panel.
   */
  const deepLinkConvId = searchParams.get("c");

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] =
    useState<Conversation | null>(null);
  const [activeContact, setActiveContact] = useState<Contact | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [whatsappConnected, setWhatsappConnected] = useState<boolean | null>(
    null
  );
  /**
   * Bumped whenever we want children (ConversationList, MessageThread)
   * to refetch from the DB — used as a safety net against missed
   * realtime events. Bumped on WS reconnect and on tab visibility →
   * visible. The initial mount fetches don't depend on this; they fire
   * once on conversationId-change as usual.
   */
  const [resyncToken, setResyncToken] = useState(0);
  // A reassignment can stop RLS-filtered realtime events for the old agent.
  useEffect(() => {
    if (!isAgent) return;
    const timer = setInterval(() => {if(document.visibilityState==="visible"){invalidateNavigationCache("conversations");invalidateNavigationCache("messages");setResyncToken((n) => n + 1);}}, 180000+Math.random()*30000);
    return () => clearInterval(timer);
  }, [isAgent]);

  /**
   * Whether the desktop contact sidebar (tags / deals / notes) is shown.
   * Defaults to `true` (the historical behaviour) and is restored from
   * localStorage after mount. We deliberately do NOT read localStorage in
   * the initializer: the server renders with `true`, so reading a stored
   * `false` synchronously would produce a hydration mismatch. The effect
   * below reconciles to the stored value right after mount instead.
   */
  const [contactPanelOpen, setContactPanelOpen] = useState(true);
  const [desktop,setDesktop]=useState(false);
  useEffect(()=>{
    const media=window.matchMedia("(min-width: 1024px)");
    const sync=()=>setDesktop(media.matches);
    sync();media.addEventListener("change",sync);
    return()=>media.removeEventListener("change",sync);
  },[]);
  const [paneWidths,setPaneWidths]=useState<PaneWidths>(DEFAULT_WIDTHS);
  const [paneReady,setPaneReady]=useState(false);
  const [availableWidth,setAvailableWidth]=useState(1100);
  const paneContainerRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    try{const raw=localStorage.getItem(PANE_WIDTH_KEY);if(raw){const v=JSON.parse(raw) as Partial<PaneWidths>;setPaneWidths({list:typeof v.list==="number"&&Number.isFinite(v.list)?clampWidth(v.list,180,560):DEFAULT_WIDTHS.list,details:typeof v.details==="number"&&Number.isFinite(v.details)?clampWidth(v.details,200,560):DEFAULT_WIDTHS.details});}}catch{}
    setPaneReady(true);
    const el=paneContainerRef.current;if(!el)return;
    const observer=new ResizeObserver(()=>setAvailableWidth(el.clientWidth));observer.observe(el);setAvailableWidth(el.clientWidth);return()=>observer.disconnect();
  },[]);
  useEffect(()=>{if(paneReady){try{localStorage.setItem(PANE_WIDTH_KEY,JSON.stringify(paneWidths));}catch{}}},[paneWidths,paneReady]);
  useEffect(() => {
    try {
      const stored = localStorage.getItem(CONTACT_PANEL_STORAGE_KEY);
      if (stored !== null) setContactPanelOpen(stored === "true");
    } catch {
      // localStorage can throw in private-browsing / sandboxed contexts.
    }
  }, []);

  const handleToggleContactPanel = useCallback(() => {
    setContactPanelOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(CONTACT_PANEL_STORAGE_KEY, String(next));
      } catch {
        // Persistence is best-effort; ignore storage failures.
      }
      return next;
    });
  }, []);

  // Fire the deep-link auto-select exactly once per URL — subsequent
  // list refreshes (realtime, manual refetch) must not snap the user
  // back to the deep-linked conversation if they've already clicked
  // elsewhere.
  const autoSelectedForDeepLinkRef = useRef<string | null>(null);
  const listPaneRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef(0);
  const openedFromListRef = useRef(false);
  const activeIdRef = useRef<string | null>(null);
  const clearThread = useCallback(() => {
    activeIdRef.current = null;
    autoSelectedForDeepLinkRef.current = null;
    setActiveConversation(null);
    setActiveContact(null);
    setMessages([]);
  }, []);
  useEffect(() => {
    const onPop = () => {
      const id = new URLSearchParams(window.location.search).get("c");
      if (!id) { openedFromListRef.current = false; clearThread(); }
      else if (id !== activeIdRef.current) { autoSelectedForDeepLinkRef.current = null; setResyncToken(n => n + 1); }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [clearThread]);
  useEffect(() => {
    if (activeConversation) { activeIdRef.current = activeConversation.id; return; }
    const frame = requestAnimationFrame(() => {
      const viewport = listPaneRef.current?.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]");
      if (viewport) viewport.scrollTop = listScrollRef.current;
    });
    return () => cancelAnimationFrame(frame);
  }, [activeConversation]);

  // Tracks conversations whose hydrate fetch is currently in flight. The
  // conv-INSERT and the first-message-INSERT events both call into
  // hydrateConversation; the dedupe here keeps it at one refetch per
  // new conversation even when both events arrive within milliseconds.
  const hydratingConvIdsRef = useRef<Set<string>>(new Set());

  /**
   * Synchronous mirror of the conversation ids currently in `conversations`
   * state. Event handlers need to know "do we already have this conv?"
   * without waiting for a setState updater to run — updaters fire during
   * reconciliation, *after* the synchronous handler code returns, so a
   * `let foundInList = false; setState(p => { foundInList = ...; return ... })`
   * flag reads as `false` in the same tick (this exact bug shipped in #105
   * and caused #106: every incoming message and every status flip fired a
   * redundant DB hydrate, swamping the supabase client and starving the
   * realtime channel). The ref is kept in sync via the effect below.
   */
  const knownConvIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const next = new Set<string>();
    for (const c of conversations) next.add(c.id);
    knownConvIdsRef.current = next;
  }, [conversations]);

  // Pull the conversation row with its `contact` joined and merge it
  // into state. Needed because Supabase Realtime payloads only carry the
  // row's own columns — a brand-new conversation arrives without a
  // contact, which surfaced as "Unknown" names, empty avatars, and
  // (when the conv-INSERT event was delayed past the message-INSERT)
  // conversations stuck on "No messages yet" until the user reloaded.
  // Also self-heals if a realtime event was missed: callers can invoke
  // this whenever they reference a conversation id they don't recognise.
  const hydrateConversation = useCallback(async (convId: string) => {
    if (hydratingConvIdsRef.current.has(convId)) return;
    hydratingConvIdsRef.current.add(convId);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("conversations")
        .select(CONVERSATION_SELECT)
        .eq("id", convId)
        .maybeSingle();
      if (error) {
        // Supabase errors have non-enumerable properties — log fields
        // explicitly so the console message isn't just `{}`.
        console.error("Failed to hydrate conversation:", {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        return;
      }
      if (!data) return;
      const fetched = normalizeConversation(data);
      setConversations((prev) => {
        const existing = prev.find((c) => c.id === fetched.id);
        if (existing) {
          // Already in state — keep its fields (a realtime UPDATE may
          // have landed while the fetch was in flight and patched
          // last_message_text / unread_count to fresher values than
          // the row we just read). Only backfill `contact`, which the
          // realtime payloads never carry.
          return prev.map((c) =>
            c.id === fetched.id
              ? { ...c, contact: c.contact ?? fetched.contact }
              : c,
          );
        }
        return [fetched, ...prev];
      });
    } finally {
      hydratingConvIdsRef.current.delete(convId);
    }
  }, []);

  // Check WhatsApp connection status on mount
  useEffect(() => {
    const checkConnection = async () => {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;

      if (!user) return;

      // whatsapp_config is one-row-per-account post-multi-user, so
      // the previous `.eq('user_id', user.id)` would miss the row
      // for any teammate who didn't personally save the config —
      // the "WhatsApp not connected" banner would show in the
      // shared inbox even though the admin had it configured.
      // Resolve account_id via the profile and query by that.
      const { data: profile } = await supabase
        .from("profiles")
        .select("account_id")
        .eq("user_id", user.id)
        .maybeSingle();
      const accountId = profile?.account_id as string | undefined;
      if (!accountId) {
        setWhatsappConnected(false);
        return;
      }

      const { data } = await supabase
        .from("whatsapp_config")
        .select("status")
        .eq("account_id", accountId)
        .maybeSingle();

      setWhatsappConnected(data?.status === "connected");
    };

    checkConnection();
  }, []);

  // Handle realtime message events
  const handleMessageEvent = useCallback(
    (event: { eventType: string; new: Message; old: Partial<Message> }) => {
      const newMsg = event.new;

      if (event.eventType === "INSERT") {
        // Add to messages if it belongs to active conversation
        if (
          activeConversation &&
          newMsg.conversation_id === activeConversation.id
        ) {
          setMessages((prev) => applyRealtimeInsert(prev, newMsg));
        }

        // Update conversation list preview. We need to know *synchronously*
        // whether the conv is already in state to decide between patching
        // the preview and triggering a hydrate — see the comment on
        // knownConvIdsRef for why a closure flag inside the updater would
        // always read false here.
        if (knownConvIdsRef.current.has(newMsg.conversation_id)) {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === newMsg.conversation_id
                ? {
                    ...c,
                    last_message_text: newMsg.content_text ?? "",
                    last_message_at: newMsg.created_at,
                    unread_count:
                      activeConversation?.id === newMsg.conversation_id
                        ? 0
                        : c.unread_count + 1,
                  }
                : c,
            ),
          );
        } else {
          // First time we're seeing this conv: the conv-INSERT event
          // hasn't landed yet, or was missed. Hydrate from the DB so
          // the row surfaces with its `contact` joined; the conv-UPDATE
          // event the webhook emits right after the message INSERT will
          // converge state when it arrives.
          hydrateConversation(newMsg.conversation_id);
        }
      }

      if (event.eventType === "UPDATE") {
        // Update message status
        setMessages((prev) =>
          prev.map((m) => (m.id === newMsg.id ? { ...m, ...newMsg } : m))
        );
      }
    },
    [activeConversation, hydrateConversation]
  );

  // Handle realtime conversation events
  const handleConversationEvent = useCallback(
    (event: {
      eventType: string;
      new: Conversation;
      old: Partial<Conversation>;
    }) => {
      const conv = event.new;
      if (isAgent && conv.assigned_agent_id !== user?.id) {
        setConversations((prev) => prev.filter((c) => c.id !== conv.id));
        if (activeConversation?.id === conv.id) {
          setActiveConversation(null);
          setActiveContact(null);
          setMessages([]);
        }
        return;
      }

      if (event.eventType === "INSERT") {
        // Prepend immediately for snappy UX so the new conv shows in the
        // list right away, then hydrate to fill in the `contact` join
        // (realtime payloads never include joins). Skip both if we
        // already have the row — that shouldn't happen normally, but
        // out-of-order delivery would have us prepending a duplicate.
        if (!knownConvIdsRef.current.has(conv.id)) {
          setConversations((prev) => {
            if (prev.some((c) => c.id === conv.id)) return prev;
            return [conv, ...prev];
          });
          hydrateConversation(conv.id);
        }
      }

      if (event.eventType === "UPDATE") {
        if (knownConvIdsRef.current.has(conv.id)) {
          // If this UPDATE is for the conv the user is currently viewing,
          // suppress the incoming unread_count — the user is reading it
          // RIGHT NOW, so any positive value would just flicker the badge
          // back on for the ~100ms it takes for the reset effect's server
          // UPDATE to round-trip. Non-active convs take the value as-is.
          const isActive = activeConversation?.id === conv.id;
          setConversations((prev) =>
            prev.map((c) =>
              c.id === conv.id
                ? {
                    ...c,
                    ...conv,
                    unread_count: isActive ? 0 : conv.unread_count,
                  }
                : c,
            ),
          );
        } else {
          // UPDATE arrived before the INSERT (or after a missed INSERT)
          // — fetch the row so it surfaces with its contact joined. The
          // patch contained in `conv` will already be reflected in what
          // the hydrate fetch returns.
          hydrateConversation(conv.id);
        }

        // Update active conversation if it changed
        if (activeConversation && conv.id === activeConversation.id) {
          setActiveConversation((prev) =>
            prev ? { ...prev, ...conv } : prev
          );
        }
      }
    },
    [activeConversation, hydrateConversation, isAgent, user?.id]
  );

  // Subscribe to realtime. The `isConnected` flag below feeds the
  // reconnect resync: realtime is best-effort and events sent while the
  // WS was disconnected (laptop sleep, network blip, background-tab
  // throttle) are simply lost. We need a way to catch up.
  const { isConnected } = useRealtime({
    channelName: "inbox-realtime",
    onMessageEvent: handleMessageEvent,
    onConversationEvent: handleConversationEvent,
    enabled: true,
  });

  /**
   * Bump `resyncToken` whenever the realtime channel transitions from
   * disconnected → connected *after* the initial connect. The initial
   * connect is covered by the children's on-mount fetches; only later
   * reconnects need a manual refetch to fill the gap.
   *
   * Tracked via a `was-connected` ref rather than a count so that React
   * strict-mode's dev-only effect double-fire doesn't read as a
   * reconnect.
   */
  const wasConnectedRef = useRef(false);
  const initialConnectDoneRef = useRef(false);
  useEffect(() => {
    if (isConnected && !wasConnectedRef.current) {
      // false → true transition
      if (initialConnectDoneRef.current) {
        setResyncToken((n) => n + 1);
      } else {
        initialConnectDoneRef.current = true;
      }
    }
    wasConnectedRef.current = isConnected;
  }, [isConnected]);

  /**
   * Refetch when the tab regains focus. Background tabs may have their
   * WS throttled by the browser even without a full disconnect, so a
   * visibilitychange → visible is a reliable signal that we may have
   * missed events. Cheap to fire; the children dedupe on their own.
   */
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        setResyncToken((n) => n + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  /**
   * Manual refresh trigger for the thread-header refresh button.
   * Bumps the same resyncToken the reconnect / visibility paths use,
   * so it goes through the existing dedupe & refetch plumbing — no
   * separate code path to keep in sync.
   */
  useEffect(()=>{
    let disposed=false;
    const versions=new Map<string,number>();
    const changed=(event:Event)=>{
      const c=(event as CustomEvent).detail;
      if(c?.table==="*"||c?.table==="profiles"){setResyncToken(n=>n+1);return;}
      if(c?.table!=="conversation_row"||typeof c.rowId!=="string")return;
      if(!c.structural&&isConnected)return;
      const id=c.rowId,version=(versions.get(id)??0)+1;versions.set(id,version);
      const remove=()=>{setConversations(prev=>prev.filter(row=>row.id!==id));if(activeConversation?.id===id){setActiveConversation(null);setActiveContact(null);setMessages([]);}};
      if(c.revoked||c.op==="DELETE"){remove();return;}
      void (async()=>{try{
        const {data,error}=await createClient().from("conversations").select(CONVERSATION_SELECT).eq("id",id).maybeSingle();
        if(disposed||versions.get(id)!==version)return;
        if(error){setResyncToken(n=>n+1);return;}
        if(!data){remove();return;}
        const row=normalizeConversation(data);
        if(isAgent&&row.assigned_agent_id!==user?.id){remove();return;}
        setConversations(prev=>[row,...prev.filter(item=>item.id!==id)]);
        if(activeConversation?.id===id){setActiveConversation(row);setActiveContact(row.contact??null);}
      }catch{if(!disposed)setResyncToken(n=>n+1);}})();
    };
    window.addEventListener("wacrm:cache-change",changed);
    return()=>{disposed=true;window.removeEventListener("wacrm:cache-change",changed);};
  },[activeConversation?.id,isAgent,user?.id,isConnected]);
  const handleManualRefresh = useCallback(() => {
    clearNavigationCache();
    setResyncToken((n) => n + 1);
  }, []);

  const handleConversationsLoaded = useCallback(
    (loaded: Conversation[]) => {
      setConversations(loaded);
      if (isAgent && activeConversation && !loaded.some((c) => c.id === activeConversation.id)) {
        setActiveConversation(null);
        setActiveContact(null);
        setMessages([]);
      }
      // Resolve a pending deep-link here rather than in an effect — this
      // is an event handler, so the setState calls below are allowed by
      // react-hooks/set-state-in-effect. Runs once per ?c=<id> URL value
      // via the ref, so realtime refreshes of the list can't snap the
      // user back to the deep-linked thread after they've navigated.
      if (
        deepLinkConvId &&
        autoSelectedForDeepLinkRef.current !== deepLinkConvId &&
        loaded.length > 0
      ) {
        autoSelectedForDeepLinkRef.current = deepLinkConvId;
        // If the deep-linked conversation is already the active one
        // (e.g. because the user clicked it in the list and we
        // router.replace()'d the URL, which made the ConversationList
        // refetch and land us back here), do NOT re-apply it. Doing so
        // would setMessages([]) on a thread whose messages have
        // already been loaded by MessageThread — and because
        // conversationId didn't change, MessageThread wouldn't
        // refetch. The thread would read "No messages yet" until a
        // full page reload rehydrated state from scratch.
        if (activeConversation?.id === deepLinkConvId) return;
        const match = loaded.find((c) => c.id === deepLinkConvId);
        if (match) {
          setActiveConversation(match);
          setActiveContact(match.contact ?? null);
          setMessages([]);
          // Mirror the optimistic unread reset that handleSelectConversation
          // does — the user just deep-linked into this conv, treat that the
          // same as a click. Leaves activeConversation.unread_count alone so
          // the MessageThread reset effect still fires the server UPDATE.
          if (match.unread_count > 0) {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === match.id ? { ...c, unread_count: 0 } : c,
              ),
            );
          }
        }
      }
    },
    [deepLinkConvId, activeConversation, isAgent]
  );

  const handleSelectConversation = useCallback(
    (conv: Conversation) => {
      // Re-clicking the already-active conversation would clear the
      // messages array, but the fetch effect in MessageThread only re-runs
      // when conversationId changes — so messages would stay empty until
      // the user navigated away and back. Bail out early instead.
      if (activeConversation?.id === conv.id) return;
      const viewport = listPaneRef.current?.querySelector<HTMLElement>("[data-radix-scroll-area-viewport]");
      if (!activeConversation && viewport) listScrollRef.current = viewport.scrollTop;
      activeIdRef.current = conv.id;
      setActiveConversation(conv);
      setActiveContact(conv.contact ?? null);
      setMessages([]);
      // Optimistically clear the unread badge for this conv. The
      // server-side reset is fired by the unread-reset effect inside
      // MessageThread (which reads activeConversation.unread_count, not
      // the list copy — so we deliberately leave that intact below to
      // keep the effect firing), and the realtime UPDATE that comes
      // back will sync to 0 again as a no-op. Zeroing the list copy
      // here means the user sees the badge disappear the instant they
      // click instead of waiting for the round-trip — and it persists
      // even if the realtime UPDATE is dropped.
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conv.id && c.unread_count > 0
            ? { ...c, unread_count: 0 }
            : c,
        ),
      );
      // Record the selection on the deep-link ref BEFORE we change the
      // URL. The router.replace below flips `deepLinkConvId`, which can
      // in turn cause ConversationList to refetch and eventually call
      // handleConversationsLoaded again. Without this line, the ref
      // still points at the previous value, the auto-select block
      // sees `ref !== deepLinkConvId`, fires a second time, and
      // clobbers the messages MessageThread just fetched.
      autoSelectedForDeepLinkRef.current = conv.id;
      // Reflect the selection in the URL so a refresh lands the user
      // back in the same thread, and so copy-paste links work. Use
      // replace() to avoid polluting browser history with every click.
      const url = new URL(window.location.href);
      url.searchParams.set("c", conv.id);
      if (!activeConversation) {
        openedFromListRef.current = true;
        window.history.pushState(null, "", url);
      } else {
        window.history.replaceState(null, "", url);
      }
    },
    [activeConversation]
  );

  // Mobile "back" — deselect the conversation so the list pane comes
  // back. Also clears the ?c= param so a refresh lands on the list
  // instead of re-opening the thread the user just backed out of.
  const handleCloseConversation = useCallback(() => {
    clearThread();
    if (openedFromListRef.current) {
      openedFromListRef.current = false;
      window.history.back();
    } else {
      const url = new URL(window.location.href);
      url.searchParams.delete("c");
      window.history.replaceState(null, "", url);
    }
  }, [clearThread]);


  const handleMessagesLoaded = useCallback(
    (loaded: Message[], conversationId: string) => {
      setMessages((prev) => mergeFetchedPage(prev, loaded, conversationId));
    },
    [],
  );

  const handleOlderMessagesLoaded = useCallback((older: Message[]) => {
    setMessages((prev) => prependOlderMessages(prev, older));
  }, []);

  const handleNewMessage = useCallback((msg: Message) => {
    setMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg];
    });
  }, []);

  const handleUpdateMessage = useCallback(
    (id: string, updates: Partial<Message>) => {
      setMessages((prev) => applyMessageUpdate(prev, id, updates));
    },
    []
  );

  const handleStatusChange = useCallback(
    (conversationId: string, status: ConversationStatus) => {
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? { ...c, status } : c))
      );
      if (activeConversation?.id === conversationId) {
        setActiveConversation((prev) => (prev ? { ...prev, status } : prev));
      }
    },
    [activeConversation]
  );

  const handleAssignChange = useCallback(
    (conversationId: string, assignedAgentId: string | null) => {
      if(isAgent && assignedAgentId!==user?.id){
        setConversations(prev=>prev.filter(c=>c.id!==conversationId));
        if(activeConversation?.id===conversationId){
          clearThread();
          const url=new URL(window.location.href);url.searchParams.delete("c");window.history.replaceState(null,"",url);
        }
        setResyncToken(n=>n+1);
        return;
      }
      setConversations(prev=>prev.map(c=>c.id===conversationId?{...c,assigned_agent_id:assignedAgentId??undefined}:c));
      if(activeConversation?.id===conversationId)setActiveConversation(prev=>prev?{...prev,assigned_agent_id:assignedAgentId??undefined}:prev);
      setResyncToken(n=>n+1);
      window.dispatchEvent(new Event("wacrm:sales-stage-changed"));
    },
    [activeConversation,isAgent,user?.id,clearThread]
  );

  // On mobile (<lg) we show a SINGLE pane — either the list or the
  // thread — rather than cramming both side-by-side. Selecting a
  // conversation slides the thread in; the thread's back button pops
  // it back to the list. On lg+ both panes render side-by-side as
  // before, unchanged.
  const hasActiveConv = !!activeConversation;
  const showDetails=desktop&&contactPanelOpen&&!!activeContact;
  const minList=180,minDetails=200;
  const minThread=300;
  const budget=Math.max(minList+(showDetails?minDetails:0),availableWidth-minThread-(showDetails?12:6));
  const listWidth=clampWidth(paneWidths.list,minList,Math.min(560,budget-(showDetails?minDetails:0)));
  const detailsWidth=showDetails?clampWidth(paneWidths.details,minDetails,Math.min(560,budget-listWidth)):0;
  const listMax=Math.min(560,budget-detailsWidth),detailsMax=Math.min(560,budget-listWidth);
  const resizePane=(side:PaneSide,value:number)=>setPaneWidths(prev=>side==="list"?{list:Math.round(clampWidth(value,minList,listMax)),details:showDetails?detailsWidth:prev.details}:{list:listWidth,details:Math.round(clampWidth(value,minDetails,detailsMax))});

  return (
    <div className="-m-4 flex h-[calc(100%+2rem)] min-h-0 flex-col overflow-hidden sm:-m-6 sm:h-[calc(100%+3rem)]">
      {/* WhatsApp connection banner — in the flex column, not absolute,
          so it pushes the panels down instead of overlapping them. */}
      {whatsappConnected === false && (
        <div className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-4 py-2">
          <WifiOff className="h-4 w-4 text-amber-400" />
          <p className="text-xs text-amber-400">
            {t("whatsappNotConnected")}
          </p>
        </div>
      )}

      <div ref={paneContainerRef} className="flex min-h-0 flex-1 overflow-hidden" style={{"--inbox-list-width":listWidth+"px","--inbox-details-width":detailsWidth+"px"} as CSSProperties}>
        {/* Left panel: Conversation list.
            Hidden on mobile when a conversation is selected so the
            thread can occupy the full width. Always visible on lg+. */}
        <div
          ref={listPaneRef}
          className={cn(
            "flex h-full min-w-0 flex-1 lg:w-[var(--inbox-list-width)] lg:flex-none",
            hasActiveConv ? "hidden lg:flex" : "flex",
          )}
        >
          <ConversationList
            activeConversationId={activeConversation?.id ?? null}
            onSelect={handleSelectConversation}
            conversations={conversations}
            onConversationsLoaded={handleConversationsLoaded}
            resyncToken={resyncToken}
            paused={!desktop&&hasActiveConv}
          />
        </div>

        <PaneDivider side="list" width={listWidth} min={minList} max={listMax} onResize={v=>resizePane("list",v)} />

        {/* Center panel: Message thread.
            Hidden on mobile when no conversation is selected so the
            list can occupy the full width. Always visible on lg+
            (shows its own empty-state if no thread is picked yet).

            `min-w-0` is load-bearing: without it, a single wide piece
            of content inside the thread (long quote preview, very
            long URL in a message body) forces the flex child past
            its share and pushes the contact-sidebar panel off-screen
            on the right. Issue #165. */}
        <div
          className={cn(
            "flex h-full min-w-0 flex-1 lg:flex",
            hasActiveConv ? "flex" : "hidden lg:flex",
          )}
        >
          <MessageThread
            conversation={activeConversation}
            contact={activeContact}
            messages={messages}
            onMessagesLoaded={handleMessagesLoaded}
            onOlderMessagesLoaded={handleOlderMessagesLoaded}
            onNewMessage={handleNewMessage}
            onUpdateMessage={handleUpdateMessage}
            onStatusChange={handleStatusChange}
            onAssignChange={handleAssignChange}
            onBack={handleCloseConversation}
            resyncToken={resyncToken}
            onRefresh={handleManualRefresh}
            contactPanelOpen={contactPanelOpen}
            onToggleContactPanel={handleToggleContactPanel}
          />
        </div>

        {/* Right panel: Contact sidebar — desktop only, and only when the
            agent hasn't collapsed it via the thread-header toggle (#258).
            On mobile it's always hidden (the `lg:block` below), so the
            toggle — which is itself desktop-only — never affects it. */}
        {showDetails && (
          <>
            <PaneDivider side="details" width={detailsWidth} min={minDetails} max={detailsMax} onResize={v=>resizePane("details",v)} />
            <div className="hidden h-full min-w-0 shrink-0 lg:block lg:w-[var(--inbox-details-width)]">
              <ContactSidebar contact={activeContact} conversationId={activeConversation?.id} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
