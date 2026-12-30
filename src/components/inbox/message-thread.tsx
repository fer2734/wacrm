"use client";
import { displayLocalPhone } from '@/lib/whatsapp/phone-utils';
const displayPhone = displayLocalPhone;
import {useContactAliases} from "@/hooks/use-contact-aliases";

import { ConversationStage } from "./conversation-stage";
import {NoteContent} from "./note-content";
import { AssignmentHistory } from "./assignment-history";
import { eligibleManualAssignees, manualAssigneeLabel } from "@/lib/inbox/assignment-history";
import { ConversationNotes } from "./conversation-notes";
import { BotIntakeSummary } from "./bot-intake-summary";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {ChatAgenda as TaskEditor} from "@/components/agenda/chat-agenda";

import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { invalidateNavigationCache,getInboxThread,inboxThreadStamp,inboxThreadRevision,saveInboxThread } from "@/lib/supabase/navigation-cache";
import { THREAD_PAGE_SIZE,resolveThreadDelta,ThreadAccessError } from "@/lib/inbox/thread-window";
import { useAuth } from "@/hooks/use-auth";
import { usePresence } from "@/hooks/use-presence";
import { PresenceDot } from "@/components/presence/presence-dot";
import { presenceLabel } from "@/lib/presence";
import { cn } from "@/lib/utils";
import type {
  Conversation,
  ContactNote,
  Message,
  MessageReaction,
  Contact,
  ConversationStatus,
  MessageTemplate,
  Profile,
  InteractiveMessagePayload,
} from "@/types";
import {
  MessageSquare,
  ChevronDown,
  ClipboardList,
  UserPlus,
  Check,
  Clock,
  ArrowLeft,
  RefreshCw,
  Copy,
  Pencil,
  CalendarPlus,
  MoreVertical,
  LockKeyhole,
} from "lucide-react";
import { differenceInHours } from "date-fns";
import {chatDay,chatDateSeparator,chatTime} from "@/lib/whatsapp-display";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { MessageBubble } from "./message-bubble";
import { AdOriginBanner } from "./ad-origin-banner";
import { ConversationThreadSurface } from "./conversation-thread-surface";
import { SharedPrivateHistory } from "./shared-private-history";
import { MessageActions } from "./message-actions";
import { MediaLightbox } from "./media-lightbox";
import { collectMediaGallery } from "@/lib/media/gallery";
import {
  MessageComposer,
  CHAT_MEDIA_BUCKET,
  type SendMediaPayload,
} from "./message-composer";
import { deleteAccountMedia } from "@/lib/storage/upload-media";
import { TemplatePicker } from "./template-picker";
import { AiThreadBanner } from "./ai-thread-banner";
import { buildReplyPreview } from "./reply-quote";
import {
  renderTemplateBody,
  templateHeaderMediaUrl,
} from "@/lib/whatsapp/template-body";
import {
  matchMessageTemplate,
  templateNamesInMessages,
} from "@/lib/whatsapp/template-message-view";
import { contactHandle } from "@/lib/whatsapp/wa-identity";
import {
  businessReactionOn,
  withBusinessReaction,
} from "@/lib/inbox/business-reaction";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  confirmedSendUpdate,
  isTempMessage,
  newTempMessageId,
} from "@/lib/inbox/optimistic-messages";

const MESSAGE_PAGE_SIZE = THREAD_PAGE_SIZE;
// This CRM tracks sales while advisors answer via their own WhatsApp numbers.
const USE_PERSONAL_WHATSAPP_ONLY = false;

interface ReplyDraft {
  id: string;
  authorLabel: string;
  preview: string;
}

interface MessageThreadProps {
  conversation: Conversation | null;
  contact: Contact | null;
  messages: Message[];
  onMessagesLoaded: (messages: Message[], conversationId: string, removedIds?: string[], denied?: boolean) => void;
  onOlderMessagesLoaded?: (messages: Message[], conversationId: string) => void;
  onNewMessage: (message: Message) => void;
  onUpdateMessage: (id: string, updates: Partial<Message>) => void;
  onStatusChange: (conversationId: string, status: ConversationStatus) => void;
  onAssignChange: (
    conversationId: string,
    assignedAgentId: string | null,
  ) => void;
  /**
   * On mobile, the thread is shown full-screen with the conversation list
   * hidden. This callback lets the page deselect the active conversation
   * and reveal the list again. Rendered as a back-arrow in the header on
   * mobile only.
   */
  onBack?: () => void;
  /**
   * Increment to force the messages + reactions fetch effects to refire.
   * Parent bumps this on realtime reconnect / tab visibility → visible
   * so the open thread catches up on any events sent while the WS was
   * disconnected or the tab was throttled. Optional so existing callers
   * keep working.
   */
  resyncToken?: number;
  /**
   * Fired by the manual-refresh button in the thread header. The parent
   * typically bumps the same `resyncToken` it controls — this gives the
   * user a way to force a refetch when they suspect realtime missed an
   * event (or they're impatient). Optional so existing callers keep
   * working; the button is only rendered when this is provided.
   */
  onRefresh?: () => void;

}


type ThreadItem={kind:"message";date:string;msg:Message}|{kind:"note";date:string;note:ContactNote};
function groupMessagesByDate(messages:Message[],notes:ContactNote[]){
 const items:ThreadItem[]=[...messages.map(msg=>({kind:"message" as const,date:msg.created_at,msg})),...notes.map(note=>({kind:"note" as const,date:note.created_at,note}))].sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
 const groups:{date:string;items:ThreadItem[]}[]=[];
 for(const item of items){const last=groups.at(-1);if(!last||chatDay(last.date)!==chatDay(item.date))groups.push({date:item.date,items:[item]});else last.items.push(item);}
 return groups;
}



/**
 * WhatsApp-style doodle background applied to the chat area (both the
 * active thread and the empty state). The SVG tile lives at
 * `/public/inbox-doodle.svg`; the slate-950 colour sits underneath so
 * the doodles read as a subtle pattern rather than a stark grid.
 *
 * Defined once at module scope so the two render paths can't drift —
 * if we ever switch the asset, both spots update together.
 */
const DOODLE_BG_CLASSES =
  "bg-background bg-[url('/inbox-doodle.svg')] bg-repeat";

export function MessageThread({
  conversation,
  contact,
  messages,
  onMessagesLoaded,
  onOlderMessagesLoaded,
  onNewMessage,
  onUpdateMessage,
  onAssignChange,
  onBack,
  resyncToken = 0,
  onRefresh,
}: MessageThreadProps) {
  const t = useTranslations("Inbox.messageThread");
  const tTimer = useTranslations("Inbox.sessionTimer");
  const tQuote = useTranslations("Inbox.replyQuote");

  const { user, accountId, accountRole, canManageMembers } = useAuth();
  const [transferPermission,setTransferPermission]=useState<string|null>(null);
  const [assignBusy,setAssignBusy]=useState(false);
  const canTransferOwn=!!user?.id&&transferPermission===user.id&&conversation?.assigned_agent_id===user.id;
  useEffect(()=>{if(!user?.id||!accountId)return;let live=true;const id=user.id;void createClient().rpc("can_transfer_own_crm").then(({data,error})=>{if(live)setTransferPermission(!error&&data===true?id:null);});return()=>{live=false;};},[user?.id,accountId]);
  const {aliases,save:saveAlias}=useContactAliases();
  const [nameEditor,setNameEditor]=useState(false);
  const [nameDraft,setNameDraft]=useState("");
  const [nameSaving,setNameSaving]=useState(false);
  const { getPresence, getRow, now } = usePresence();
  const [loading, setLoading] = useState(false);
  const [loadedThread,setLoadedThread]=useState<string|null>(null);
  const [failedThread,setFailedThread]=useState<string|null>(null);
  const [retryThread,setRetryThread]=useState(0);
  const [threadNotes,setThreadNotes]=useState<ContactNote[]>([]);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [agendaOpen, setAgendaOpen] = useState(false);
  useEffect(() => { setSummaryExpanded(false); setAgendaOpen(false); }, [conversation?.id]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatestRef = useRef(true);
  const scrollConversationRef = useRef<string | undefined>(undefined);
  const fetchedConversationRef = useRef<string | undefined>(undefined);
  const lastMessageResync = useRef({resyncToken,retryThread});
  const scrollAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const [olderPages, setOlderPages] = useState<{
    conversationId: string;
    hasOlder: boolean;
  } | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profilesVersion, setProfilesVersion] = useState(0);
  const [reactions, setReactions] = useState<MessageReaction[]>([]);
  const [sentTemplates, setSentTemplates] = useState<MessageTemplate[]>([]);
  const sentTemplateNames = useMemo(
    () => templateNamesInMessages(messages).join("\n"),
    [messages],
  );
  useEffect(() => {
    if (!sentTemplateNames) return;

    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("message_templates")
        .select("*")
        .in("name", sentTemplateNames.split("\n"));

      if (cancelled) return;
      if (error) {
        console.error("Failed to fetch sent templates:", error);
        return;
      }
      setSentTemplates((data as MessageTemplate[]) ?? []);
    })();

    return () => {
      cancelled = true;
    };
  }, [sentTemplateNames]);
  // Purely visual spin state for the manual-refresh button. The actual
  // refetch is fire-and-forget through `onRefresh` (which bumps the
  // parent's resyncToken); the 700ms spin is just feedback so the click
  // doesn't feel like a no-op. Cleared via the timer ref on unmount.
  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (refreshTimerRef.current !== null) {
        clearTimeout(refreshTimerRef.current);
      }
    };
  }, []);
  const handleRefreshClick = useCallback(() => {
    if (isRefreshing || !onRefresh) return;
    setIsRefreshing(true);
    onRefresh();
    refreshTimerRef.current = setTimeout(() => {
      setIsRefreshing(false);
      refreshTimerRef.current = null;
    }, 700);
  }, [isRefreshing, onRefresh]);
  const [replyTo, setReplyTo] = useState<ReplyDraft | null>(null);
  // Which attachment the media viewer is showing. Lives here rather than in
  // the bubble so the viewer can page through every image/video in the
  // thread (issue #373). Paired with the conversation it belongs to and read
  // back through that check below, so switching threads closes the viewer
  // without an effect racing the messages refetch.
  const [openMedia, setOpenMedia] = useState<{
    conversationId: string;
    messageId: string;
  } | null>(null);

  // Profiles are bounded by RLS to rows the current user is allowed to
  // see — today that's just the current user, but the dropdown keeps the
  // shape ready for shared-team workspaces without a refactor.
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase
      .from("profiles")
      .select("*")
      .order("full_name")
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error("Failed to fetch profiles:", error);
          return;
        }
        setProfiles((data as Profile[]) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [profilesVersion]);

  // 24-hour session timer
  const sessionInfo = useMemo(() => {
    const lastCustomerMsg = [...messages].reverse().find((m) => m.sender_type === "customer" && m.conversation_id===conversation?.id);
    const inbound=Math.max(Date.parse(lastCustomerMsg?.created_at??"")||0,Date.parse(conversation?.last_inbound_at??"")||0);
    if(!inbound)return {expired:true,remaining:loadedThread===conversation?.id?tTimer("noCustomerMessages"):"Verificando sesión…"};
    const hoursSince = differenceInHours(new Date(), new Date(inbound));
    const expired = hoursSince >= 24;

    if (expired) {
      return { expired: true, remaining: tTimer("expired") };
    }

    const hoursLeft = 24 - hoursSince;
    const remaining =
      hoursLeft >= 1
        ? tTimer("xhRemaining", { hours: Math.floor(hoursLeft) })
        : tTimer("xmRemaining", { minutes: Math.floor(hoursLeft * 60) });

    return { expired, remaining };
  }, [messages, tTimer, conversation?.id, conversation?.last_inbound_at, loadedThread]);

  // Store latest callback in a ref so fetchMessages doesn't need to
  // depend on `onMessagesLoaded` — otherwise parent re-renders cause
  // fetchMessages to change → useEffect re-fires → refetch → realtime
  // UPDATE on conversations.unread_count → parent re-renders → LOOP.
  // The ref is written inside an effect so the mutation doesn't happen
  // during render (React 19 refs rule); consumers only read `.current`
  // inside the async fetch completion, which runs after the render.
  const onMessagesLoadedRef = useRef(onMessagesLoaded);
  useEffect(() => {
    onMessagesLoadedRef.current = onMessagesLoaded;
  });

  const conversationId = conversation?.id;
  const hasUnread = (conversation?.unread_count ?? 0) > 0;
  const hasOlderMessages =
    !!olderPages && olderPages.conversationId === conversationId && olderPages.hasOlder;

  const mediaMessageId =
    openMedia && openMedia.conversationId === conversationId
      ? openMedia.messageId
      : null;
  const handleMediaChange = useCallback(
    (messageId: string | null) => {
      setOpenMedia(
        messageId && conversationId ? { conversationId, messageId } : null,
      );
    },
    [conversationId],
  );

  // Fetch messages whenever the selected conversation changes. Kept
  // separate from the unread-reset effect so that incoming messages
  // arriving while the thread is open don't trigger a full refetch —
  // they only flip hasUnread, which only the reset effect listens to.
  useEffect(() => {
    if (!conversationId||!accountId||!user?.id||!accountRole) return;

    const forced=lastMessageResync.current.resyncToken!==resyncToken||lastMessageResync.current.retryThread!==retryThread;
    if(forced){
      invalidateNavigationCache("messages",{conversationId});
      lastMessageResync.current={resyncToken,retryThread};
    }
    const supabase = createClient();
    let cancelled = false;
    const controller = new AbortController();

    (async () => {
      const cached=getInboxThread(conversationId);
      if(cached){
        setOlderPages({conversationId,hasOlder:cached.messages.length===MESSAGE_PAGE_SIZE});
        fetchedConversationRef.current=conversationId;
        setLoadedThread(conversationId);
        onMessagesLoadedRef.current(cached.messages,conversationId);
        setLoading(false);
        if(!cached.dirty&&!forced){setFailedThread(null);return;}
      }
      if (fetchedConversationRef.current !== conversationId) setLoading(true);
      setFailedThread(null);
      try{
        for(let attempt=0;attempt<2&&!cancelled;attempt++){
          const request=new AbortController();
          const cancel=()=>request.abort();
          controller.signal.addEventListener("abort",cancel,{once:true});
          const timeout=setTimeout(cancel,20000);
          try{
            const stamp=inboxThreadStamp(),revision=inboxThreadRevision(conversationId);
            const {data,error,status}=await supabase.rpc("inbox_message_delta",{p_conversation:conversationId,p_limit:MESSAGE_PAGE_SIZE,p_known:cached?.versions??{}}).abortSignal(request.signal);
            if(cancelled)return;
            let newestPage:Message[],versions:Record<string,string>,removedIds:string[];
            if(error){
              // Older deployments without this RPC still use the scoped RLS read.
              if(status===401||status===403)throw new ThreadAccessError("La sesión o los permisos cambiaron.");
              if(error.code!=="PGRST202"&&error.code!=="42883")throw error;
              const fallback=await supabase.from("messages").select("*").eq("conversation_id",conversationId)
                .order("created_at",{ascending:false}).order("id",{ascending:false}).limit(MESSAGE_PAGE_SIZE).abortSignal(request.signal);
              if(cancelled)return;
              if(fallback.error)throw fallback.error;
              newestPage=((fallback.data??[]) as Message[]).slice().reverse();versions={};removedIds=[];
            }else{
              const delta=resolveThreadDelta(conversationId,cached,data);
              newestPage=delta.messages;versions=delta.versions;removedIds=delta.removedIds;
            }
            if(cancelled)return;
            saveInboxThread(conversationId,stamp,revision,newestPage,versions);
            if(fetchedConversationRef.current!==conversationId||cached)setOlderPages({conversationId,hasOlder:newestPage.length===MESSAGE_PAGE_SIZE});
            fetchedConversationRef.current=conversationId;
            setLoadedThread(conversationId);
            onMessagesLoadedRef.current(newestPage,conversationId,removedIds);
            return;
          }catch(error){
            if(cancelled)return;
            if(error instanceof ThreadAccessError||(error as {code?:string})?.code==="42501"){
              invalidateNavigationCache("messages",{conversationId,structural:true});
              onMessagesLoadedRef.current([],conversationId,[],true);return;
            }
            if(attempt===1){console.error("Failed to fetch messages:",error);setFailedThread(conversationId);}
            else await new Promise<void>(resolve=>setTimeout(resolve,3000+Math.random()*2000));
          }finally{clearTimeout(timeout);controller.signal.removeEventListener("abort",cancel);}
        }
      }finally{if(!cancelled)setLoading(false);}
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
    // `resyncToken` is included so the parent can force a refetch when
    // the realtime channel reconnects or the tab regains focus —
    // realtime is best-effort and any message events sent while the WS
    // was disconnected or throttled are otherwise lost.
  }, [conversationId, resyncToken,accountId,user?.id,accountRole,retryThread]);

  const loadOlderMessages = useCallback(async () => {
    const oldest = messages.find((m) => !isTempMessage(m));
    if (!conversationId || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const { data, error } = await createClient()
        .from("messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .lte("created_at", oldest.created_at)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
      if (error) {
        console.error("Failed to fetch older messages:", error);
        toast.error(t("loadOlderFailed"));
        return;
      }
      const olderPage = ((data ?? []) as Message[]).slice().reverse();
      setOlderPages({
        conversationId,
        hasOlder: olderPage.length === MESSAGE_PAGE_SIZE,
      });
      const knownIds = new Set(messages.map((m) => m.id));
      const el = scrollRef.current;
      if (el && olderPage.some((m) => !knownIds.has(m.id))) {
        scrollAnchorRef.current = {
          scrollHeight: el.scrollHeight,
          scrollTop: el.scrollTop,
        };
      }
      onOlderMessagesLoaded?.(olderPage,conversationId);
    } finally {
      setLoadingOlder(false);
    }
  }, [conversationId, loadingOlder, messages, onOlderMessagesLoaded, t]);

  // Reactions fetch — pulls the current state from the DB. Kept separate
  // from the channel subscription below so a `resyncToken` bump just
  // refetches the rows without also tearing down and rebuilding the
  // realtime channel.
  useEffect(() => {
    if (!conversationId) {
      setReactions([]);
      return;
    }
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("message_reactions")
        .select("*")
        .eq("conversation_id", conversationId);
      if (cancelled) return;
      if (error) {
        console.error("Failed to fetch reactions:", error);
        return;
      }
      setReactions((data as MessageReaction[]) ?? []);
    })();

    return () => {
      cancelled = true;
    };
  }, [conversationId, resyncToken]);

  // Reactions realtime subscription per conversation. Subscribing here
  // (not at the page level) keeps the channel scoped to the visible
  // conversation and avoids cross-conversation chatter on a busy inbox.
  useEffect(() => {
    if (!conversationId) return;
    const supabase = createClient();

    const channel = supabase
      .channel(`reactions:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "message_reactions",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as MessageReaction;
          setReactions((prev) => {
            if (prev.some((r) => r.id === row.id)) return prev;
            // Swap any matching optimistic temp row for the real one so
            // the pill doesn't double up after a successful POST.
            const tempIdx = prev.findIndex(
              (r) =>
                r.id.startsWith("temp-") &&
                r.message_id === row.message_id &&
                r.actor_type === row.actor_type &&
                r.actor_id === row.actor_id,
            );
            if (tempIdx >= 0) {
              const copy = prev.slice();
              copy[tempIdx] = row;
              return copy;
            }
            return [...prev, row];
          });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "message_reactions",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as MessageReaction;
          setReactions((prev) => prev.map((r) => (r.id === row.id ? row : r)));
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "message_reactions",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const old = payload.old as Partial<MessageReaction>;
          if (!old?.id) return;
          setReactions((prev) => prev.filter((r) => r.id !== old.id));
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId]);

  // Clear any in-progress reply draft when the active conversation changes —
  // a quote pulled from conversation A shouldn't bleed into conversation B.
  useEffect(() => {
    setReplyTo(null);
  }, [conversationId]);

  // Reset the server-side unread_count to 0 whenever an unread count
  // surfaces on the active conversation — covers both (a) opening a
  // conversation that had unread messages and (b) new messages arriving
  // while the user is already viewing the thread (webhook server-bumps
  // unread_count to N+1; the realtime UPDATE propagates it into the
  // client, which re-runs this effect and flips it back to 0).
  //
  // Guarding on hasUnread prevents the eq-update loop: once unread_count
  // is 0 the condition is false, so no further UPDATE is issued.
  useEffect(() => {
    if (!conversationId || !hasUnread) return;
    const supabase = createClient();
    supabase
      .from("conversations")
      .update({ unread_count: 0 })
      .eq("id", conversationId)
      .then(({ error }) => {
        if (error) console.error("Failed to reset unread_count:", error);
      });
  }, [conversationId, hasUnread]);

  // Follow new messages only while the user is near the bottom.
  // Keep history in place during realtime updates and background resyncs.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !conversationId) return;
    if (scrollConversationRef.current !== conversationId) {
      scrollConversationRef.current = conversationId;
      followLatestRef.current = true;
      scrollAnchorRef.current = null;
    }
    const anchor = scrollAnchorRef.current;
    scrollAnchorRef.current = null;
    if (anchor) {
      el.scrollTop = el.scrollHeight - anchor.scrollHeight + anchor.scrollTop;
      return;
    }
    if (followLatestRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, conversationId, loading, threadNotes]);

  const handleSend = useCallback(
    async (text: string, replyToId?: string) => {
      if (!conversation) return;

      const tempId = newTempMessageId();

      // Optimistic update — shows the message immediately with "sending" status
      const optimisticMsg: Message = {
        id: tempId,
        conversation_id: conversation.id,
        sender_type: "agent",
        content_type: "text",
        content_text: text,
        status: "sending",
        created_at: new Date().toISOString(),
        reply_to_message_id: replyToId,
      };
      onNewMessage(optimisticMsg);
      setReplyTo(null);

      try {
        const res = await fetch("/api/whatsapp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: conversation.id,
            message_type: "text",
            content_text: text,
            reply_to_message_id: replyToId,
          }),
        });

        const payload = await res.json().catch(() => ({}));

        if (!res.ok) {
          const reason = payload?.error || `HTTP ${res.status}`;
          console.error("Failed to send message:", reason);
          toast.error(t("sendFailed", { reason }));
          // Mark the optimistic bubble as failed so the user sees what happened
          onUpdateMessage(tempId, { status: "failed" });
          return;
        }

        // Success — the realtime INSERT event will replace the temp bubble
        // with the real DB row. If realtime hasn't arrived yet, at least
        // flip status to 'sent' so the UI stops showing "sending".
        onUpdateMessage(tempId, confirmedSendUpdate(payload));
      } catch (err) {
        console.error("Failed to send message:", err);
        const reason = err instanceof Error ? err.message : t("networkError");
        toast.error(t("sendFailed", { reason }));
        onUpdateMessage(tempId, { status: "failed" });
      }
    },
    [conversation, onNewMessage, onUpdateMessage, t]
  );

  const handleSendMedia = useCallback(
    async (payload: SendMediaPayload) => {
      if (!conversation) return;

      // Documents show their filename in our own bubble (and to the
      // recipient as the Meta caption when no caption was typed); other
      // kinds use the caption as-is. Audio carries no caption.
      const contentText =
        payload.kind === "document"
          ? payload.caption || payload.filename || t("documentFallback")
          : payload.caption;

      const tempId = newTempMessageId();
      const optimisticMsg: Message = {
        id: tempId,
        conversation_id: conversation.id,
        sender_type: "agent",
        content_type: payload.kind,
        content_text: contentText,
        media_url: payload.mediaUrl,
        status: "sending",
        created_at: new Date().toISOString(),
        reply_to_message_id: payload.replyToId,
      };
      onNewMessage(optimisticMsg);
      setReplyTo(null);

      try {
        const res = await fetch("/api/whatsapp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: conversation.id,
            message_type: payload.kind,
            media_url: payload.mediaUrl,
            content_text: contentText,
            filename: payload.filename,
            reply_to_message_id: payload.replyToId,
          }),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          const reason = data?.error || `HTTP ${res.status}`;
          console.error("Failed to send media:", reason);
          toast.error(t("sendFailed", { reason }));
          onUpdateMessage(tempId, { status: "failed" });
          // The upload never reached the recipient — GC the orphaned
          // object rather than leaving it in the public bucket forever.
          void deleteAccountMedia(CHAT_MEDIA_BUCKET, payload.path).catch(() => {});
          return;
        }

        onUpdateMessage(tempId, confirmedSendUpdate(data));
      } catch (err) {
        console.error("Failed to send media:", err);
        const reason = err instanceof Error ? err.message : t("networkError");
        toast.error(t("sendFailed", { reason }));
        onUpdateMessage(tempId, { status: "failed" });
        void deleteAccountMedia(CHAT_MEDIA_BUCKET, payload.path).catch(() => {});
      }
    },
    [conversation, onNewMessage, onUpdateMessage, t],
  );

  const handleSendInteractive = useCallback(
    async (payload: InteractiveMessagePayload, replyToId?: string) => {
      if (!conversation) return;

      const tempId = newTempMessageId();
      // Optimistic bubble — renders the buttons/list immediately via the
      // interactive_payload, same as the persisted row will.
      const optimisticMsg: Message = {
        id: tempId,
        conversation_id: conversation.id,
        sender_type: "agent",
        content_type: "interactive",
        content_text: payload.body,
        interactive_payload: payload,
        status: "sending",
        created_at: new Date().toISOString(),
        reply_to_message_id: replyToId,
      };
      onNewMessage(optimisticMsg);

      try {
        const res = await fetch("/api/whatsapp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: conversation.id,
            message_type: "interactive",
            interactive_payload: payload,
            reply_to_message_id: replyToId,
          }),
        });

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          const reason = data?.error || `HTTP ${res.status}`;
          console.error("Failed to send interactive message:", reason);
          toast.error(t("sendFailed", { reason }));
          onUpdateMessage(tempId, { status: "failed" });
          return;
        }

        onUpdateMessage(tempId, confirmedSendUpdate(data));
      } catch (err) {
        console.error("Failed to send interactive message:", err);
        const reason = err instanceof Error ? err.message : t("networkError");
        toast.error(t("sendFailed", { reason }));
        onUpdateMessage(tempId, { status: "failed" });
      }
    },
    [conversation, onNewMessage, onUpdateMessage, t],
  );

  const handleOpenTemplates = useCallback(() => {
    setTemplateModalOpen(true);
  }, []);

  const handleSendTemplate = useCallback(
    async (
      template: MessageTemplate,
      values: {
        body: string[];
        headerText?: string;
        buttonParams?: Record<number, string>;
      },
    ) => {
      if (!conversation) return;

      const renderedBody = renderTemplateBody(template.body_text, values.body);
      const tempId = newTempMessageId();

      const optimisticMsg: Message = {
        id: tempId,
        conversation_id: conversation.id,
        sender_type: "agent",
        content_type: "template",
        content_text: renderedBody,
        media_url: templateHeaderMediaUrl(template) ?? undefined,
        template_name: template.name,
        status: "sending",
        created_at: new Date().toISOString(),
      };
      onNewMessage(optimisticMsg);

      try {
        const res = await fetch("/api/whatsapp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: conversation.id,
            message_type: "template",
            template_name: template.name,
            template_language: template.language,
            // Structured params drive the new send-builder path
            // (header media + URL button substitution). Body values
            // are mirrored under both shapes so the route can fall
            // back if the template row isn't found locally.
            template_message_params: {
              body: values.body,
              headerText: values.headerText,
              buttonParams: values.buttonParams,
            },
            template_params: values.body,
            content_text: renderedBody,
          }),
        });

        const payload = await res.json().catch(() => ({}));

        if (!res.ok) {
          const reason = payload?.error || `HTTP ${res.status}`;
          console.error("Failed to send template:", reason);
          toast.error(t("sendTemplateFailed", { reason }));
          onUpdateMessage(tempId, { status: "failed" });
          return;
        }

        onUpdateMessage(tempId, confirmedSendUpdate(payload));
      } catch (err) {
        console.error("Failed to send template:", err);
        const reason = err instanceof Error ? err.message : t("networkError");
        toast.error(t("sendTemplateFailed", { reason }));
        onUpdateMessage(tempId, { status: "failed" });
      }
    },
    [conversation, onNewMessage, onUpdateMessage, t],
  );

  // Build a quick id → Message map so reply quotes can be rendered without
  // an extra fetch — the thread already holds the full conversation.
  const messagesById = useMemo(() => {
    const map = new Map<string, Message>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  // Images + videos in the thread, in order — the set the media viewer
  // pages through with ← / →.
  const mediaGallery = useMemo(() => collectMediaGallery(messages), [messages]);

  // Bucket reactions by their target message_id for O(1) per-bubble lookup.
  const reactionsByMessageId = useMemo(() => {
    const map = new Map<string, MessageReaction[]>();
    for (const r of reactions) {
      const bucket = map.get(r.message_id);
      if (bucket) bucket.push(r);
      else map.set(r.message_id, [r]);
    }
    return map;
  }, [reactions]);

  const contactDisplayName =
    contact?.name || (contact ? displayPhone(contactHandle(contact)) : "") || t("customer");

  // Author label for a quoted message: "You" when we sent the parent,
  // contact name when the customer sent it.
  const authorLabelFor = useCallback(
    (m: Message): string => {
      const isAgentMsg =
        m.sender_type === "agent" || m.sender_type === "bot";
      return isAgentMsg ? t("you") : contactDisplayName;
    },
    [contactDisplayName, t],
  );

  const handleStartReply = useCallback(
    (msg: Message) => {
      setReplyTo({
        id: msg.id,
        authorLabel: authorLabelFor(msg),
        preview: buildReplyPreview(msg, tQuote),
      });
    },
    [authorLabelFor],
  );

  // Single reaction-set primitive. emoji === "" removes; otherwise adds/swaps.
  // The "toggle" semantic (pill click) is computed at the call site where the
  // current reactions for the bubble are already in scope — keeps this
  // function dependency-free w.r.t. the reaction list.
  const postReaction = useCallback(
    async (messageId: string, emoji: string) => {
      if (!user?.id || !conversation) {
        console.warn("[reactions] missing user or conversation");
        return;
      }
      if (messageId.startsWith("temp-")) {
        toast.error(t("waitForSending"));
        return;
      }

      const convId = conversation.id;
      const userId = user.id;
      let snapshot: MessageReaction[] = [];

      // Functional updater — captures the freshest reactions list, never a
      // stale closure. Snapshot stored for rollback on POST failure.
      setReactions((prev) => {
        snapshot = prev;
        return withBusinessReaction(prev, {
          messageId,
          conversationId: convId,
          userId,
          emoji,
          now: new Date(),
        });
      });

      try {
        const res = await fetch("/api/whatsapp/react", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message_id: messageId, emoji }),
        });
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload?.error || `HTTP ${res.status}`);
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : t("networkError");
        toast.error(t("reactionFailed", { reason }));
        setReactions(snapshot);
      }
    },
    [conversation, user?.id, t],
  );

  const handleAssignChange = useCallback(
    async (agentId: string | null) => {
      if (!conversation) return;

      if (agentId === (conversation.assigned_agent_id ?? null) || assignBusy || (!canManageMembers && (!canTransferOwn || !agentId || agentId===user?.id))) return;
      if (!canManageMembers && !window.confirm("¿Reasignar este cliente al asesor seleccionado? Dejará de estar en tu bandeja.")) return;
      setAssignBusy(true);
      try {
        const {data,error}=await createClient().rpc("assign_crm_conversation_to_agent",{p_conversation_id:conversation.id,p_target_user_id:agentId});
        if(error||data!==agentId)throw error??new Error("Transferencia rechazada");
        toast.success(agentId?"Cliente reasignado":"Cliente sin asignar");
        onAssignChange(conversation.id,agentId);
        window.dispatchEvent(new Event("wacrm:assignment-changed"));
      } catch {
        toast.error(t("assignmentUpdateFailed"));
        setProfilesVersion(v=>v+1);
      } finally {setAssignBusy(false);}
    },
    [conversation, onAssignChange, t, assignBusy, canManageMembers, canTransferOwn, user?.id],
  );

  const eligibleAssignees=eligibleManualAssignees(profiles,canManageMembers,user?.id);

  // Empty state — same WhatsApp-style doodle background as the active
  // thread below, so swapping between empty/selected doesn't change the
  // pattern under the user's eye.
  if (!conversation || !contact) {
    return (
      <ConversationThreadSurface conversationId={null} className={cn("flex flex-1 flex-col items-center justify-center", DOODLE_BG_CLASSES)}>
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted">
          <MessageSquare className="h-8 w-8 text-muted-foreground" />
        </div>
        <h3 className="mt-4 text-sm font-medium text-muted-foreground">
          {t("selectConversation")}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("selectConversationHint")}
        </p>
      </ConversationThreadSurface>
    );
  }

  const displayName = displayPhone(aliases[contact.id] || contact.name || contactHandle(contact));
  const phoneNumber = contact.phone || "";
  const localPhoneNumber = displayLocalPhone(phoneNumber);
  const messageGroups = groupMessagesByDate(messages,threadNotes.filter(n=>n.contact_id===contact?.id));
  const assignedAgentId = conversation.assigned_agent_id ?? null;
  const currentAssignee = profiles.find((p) => p.user_id === assignedAgentId);
  const assignLabel = assignedAgentId
    ? manualAssigneeLabel(currentAssignee)
    : t("assign");

  return (
    // `min-w-0` is load-bearing: the page already puts min-w-0 on the
    // thread's flex *wrapper* (issue #165), but this root keeps the
    // default `min-width: auto`, so a single wide message (long unbroken
    // URL/word) expands the whole thread past its flex share and the chat
    // paints on top of the contact sidebar at lg+ — outgoing bubbles get
    // clipped and the hover toolbar overlaps the Tags panel. Letting the
    // root shrink lets the bubbles' break-words / max-w caps apply.
    // Issue #257.
    <ConversationThreadSurface conversationId={conversation.id} className={cn("crm-thread flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden", DOODLE_BG_CLASSES)}>
      {/* Header — solid card surface sits on top of the doodle so the
          name/avatar/dropdowns stay legible. */}
      <div className="crm-chat-header z-20 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-1.5 py-0.5 sm:gap-2 sm:px-4 sm:py-3 lg:gap-1.5 lg:px-2 lg:py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-3 lg:gap-1.5">
          {/* Back-to-list button — mobile only. Hidden on lg+ where the
              conversation list is always visible next to the thread. */}
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={t("backToConversations")}
              className="crm-header-action flex size-8 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-muted sm:mr-0 lg:hidden"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="crm-thread-identity-avatar hidden size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium text-foreground sm:flex lg:size-8">
            {displayName.charAt(0).toUpperCase()}
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-y-0.5">
            <div className="flex w-full min-w-0 items-center gap-0.5">
              <span className="crm-header-name min-w-0 break-words text-sm font-semibold leading-tight [overflow-wrap:anywhere] line-clamp-2 lg:text-[12px] lg:font-bold" title={displayName}>{displayName}</span>
              <button type="button" onClick={() => {setNameDraft(aliases[contact.id] || contact.name || "");setNameEditor(true);}}
                aria-label="Editar nombre visible" title="Editar nombre visible"
                className="crm-compact-action hidden size-7 shrink-0 items-center justify-center rounded-md text-primary hover:bg-muted lg:flex">
                <Pencil className="size-3.5" />
              </button>
            </div>
            <div className="crm-header-phone flex max-w-full min-w-0 items-center gap-1 whitespace-nowrap text-xs leading-tight text-muted-foreground lg:!text-[12px] lg:!font-bold">
              <span className="min-w-0 truncate select-text" title={displayPhone(contactHandle(contact))}>{displayPhone(contactHandle(contact))}</span>
              {phoneNumber && <button type="button" className="inline-flex size-6 shrink-0 items-center justify-center rounded text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"
                aria-label="Copiar teléfono" title={`Copiar teléfono: ${localPhoneNumber}`}
                onClick={() => void navigator.clipboard.writeText(localPhoneNumber).then(() => toast.success("Teléfono copiado")).catch(() => toast.error("No se pudo copiar el teléfono"))}>
                <Copy className="size-3.5" />
              </button>}
            </div>
          </div>
          {/* Session timer badge — hidden on the narrowest phones so
              the name + back arrow keep their room. */}
          <Badge
            variant="outline"
            className={cn(
              "crm-thread-session-timer ml-1 hidden shrink-0 gap-1 border-border text-[10px] sm:inline-flex sm:ml-2 lg:ml-0",
              sessionInfo.expired ? "!hidden" : "text-primary"
            )}
          >
            <Clock className="h-3 w-3" />
            {sessionInfo.remaining}
          </Badge>
        </div>

        <div className="crm-header-actions flex shrink-0 items-center gap-1 pl-0 lg:min-w-0 lg:gap-1.5">
          <DropdownMenu><DropdownMenuTrigger type="button" aria-label="Más opciones del contacto" className="inline-flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-muted lg:hidden"><MoreVertical className="size-4"/></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onClick={()=>{setNameDraft(aliases[contact.id]||contact.name||"");setNameEditor(true);}}><Pencil className="mr-2 size-4"/>Editar nombre</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
          <button type="button" onClick={() => setAgendaOpen(true)}
            aria-label="Agendar seguimiento para este cliente"
            title="Agendar llamada, entrevista o seguimiento"
            className="crm-header-action inline-flex size-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 sm:h-10 sm:w-auto sm:px-2 lg:h-7 lg:rounded-md lg:px-1.5">
            <CalendarPlus className="size-4" />
            <span className="hidden text-xs font-semibold sm:inline">Agenda</span>
          </button>
          {/* Manual refresh — forces a refetch of the messages + the
              conversation list (the parent bumps its resyncToken). Useful
              when realtime missed an event or the agent just wants to be
              sure nothing's stale. Only rendered when the parent wires
              up `onRefresh`. */}
          {onRefresh && (
            <button
              type="button"
              onClick={handleRefreshClick}
              disabled={isRefreshing}
              aria-label={t("refreshConversation")}
              title={t("refresh")}
              className={cn(
                "hidden h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-60 sm:inline-flex lg:hidden",
              )}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")}
              />
            </button>
          )}

          {/* Admins assign any conversation; selected agents transfer their own. */}
          {(canManageMembers||canTransferOwn) && <DropdownMenu>
            <DropdownMenuTrigger
              disabled={assignBusy}
              aria-label="Asignar cliente a otro asesor"
              title="Asignar cliente a otro asesor"
              className={cn(
                "crm-thread-assignee inline-flex h-8 min-w-0 items-center justify-center gap-0.5 rounded-md px-1 text-xs hover:bg-muted sm:h-7 sm:gap-1 sm:px-2 lg:px-1.5",
                assignedAgentId ? "text-primary" : "text-muted-foreground"
              )}
            >
              <UserPlus className="h-3 w-3" />
              <span className="hidden max-w-40 min-w-0 truncate sm:inline lg:max-w-28" title={assignLabel}>{assignLabel}</span>
              <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="border-border bg-popover"
            >
              {eligibleAssignees.length === 0 ? (
                <DropdownMenuItem disabled className="text-sm text-muted-foreground">
                  {t("noTeammates")}
                </DropdownMenuItem>
              ) : (
                eligibleAssignees.map((p) => {
                  const isSelected = p.user_id === assignedAgentId;
                  const presence = getPresence(p.user_id);
                  return (
                    <DropdownMenuItem
                      key={p.id}
                      onClick={() => handleAssignChange(p.user_id)}
                      className={cn(
                        "text-sm",
                        isSelected ? "text-primary" : "text-popover-foreground"
                      )}
                    >
                      <PresenceDot
                        status={presence}
                        label={presenceLabel(
                          presence,
                          getRow(p.user_id)?.last_seen_at ?? null,
                          now
                        )}
                        className="mr-2"
                      />
                      <span className="flex-1">
                        {manualAssigneeLabel(p)}
                        {p.user_id === user?.id ? t("me") : ""}
                      </span>
                      {isSelected && <Check className="ml-2 h-3 w-3" />}
                    </DropdownMenuItem>
                  );
                })
              )}
              {canManageMembers && assignedAgentId && (
                <>
                  <DropdownMenuSeparator className="bg-border" />
                  <DropdownMenuItem
                    onClick={() => handleAssignChange(null)}
                    className="text-sm text-muted-foreground"
                  >
                    {t("unassign")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>}
          {!(canManageMembers||canTransferOwn)&&<span className="crm-thread-assignee hidden h-7 min-w-0 items-center gap-1 rounded-md bg-muted px-1.5 text-xs font-medium text-foreground lg:inline-flex" title={assignedAgentId?assignLabel:"Sin asesor asignado"}><UserPlus className="size-3 shrink-0"/><span className="max-w-28 min-w-0 truncate">{assignedAgentId?assignLabel:"Sin asignar"}</span></span>}
        </div>
      </div>

      <AdOriginBanner key={conversation.id} conversationId={conversation.id} messages={messages} resyncToken={resyncToken} />

      <TaskEditor open={agendaOpen} onOpenChange={setAgendaOpen}
        contact={{ id: contact.id, name: displayName, phone: phoneNumber }} />
      <div className="crm-conversation-toolbar flex min-h-0 min-w-0 flex-col overflow-hidden">
        <AssignmentHistory key={conversation.id} contactId={contact.id} assignedAgentId={assignedAgentId} assignedAt={conversation.assigned_at} assignedLabel={assignLabel} mobile />
        <ConversationStage contactId={contact.id} key={conversation.id} conversationId={conversation.id} reviewEnabled={!!conversation.assigned_agent_id && (canManageMembers || conversation.assigned_agent_id===user?.id)} />
        <ConversationNotes key={contact.id} contactId={contact.id} onNotesChange={setThreadNotes}
          infoToggle={<button type="button" aria-expanded={summaryExpanded} onClick={()=>setSummaryExpanded(v=>!v)} className="crm-compact-action inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-border px-2 text-xs font-semibold text-foreground hover:bg-muted aria-expanded:border-primary/30 aria-expanded:bg-primary/10 aria-expanded:text-primary"><ClipboardList className="size-3.5 shrink-0"/>Resumen Bot <ChevronDown className={cn("size-3 transition-transform",summaryExpanded&&"rotate-180")}/></button>}
          infoContent={summaryExpanded?<BotIntakeSummary key={conversation.id} conversationId={conversation.id} contactId={contact.id} showHeading={false}/>:null}/>

  
      </div>

      {/* Messages Area */}
      <div ref={scrollRef} onScroll={(event) => { const el = event.currentTarget; followLatestRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 80; }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 py-1 sm:px-3 sm:py-1.5">
        <SharedPrivateHistory key={conversation.id} conversationId={conversation.id} />
        {failedThread===conversationId && messages.length===0 ? (
          <div role="alert" className="flex flex-col items-center gap-2 py-12 text-sm text-muted-foreground">
            <p>No se pudieron cargar los mensajes.</p>
            <Button size="sm" variant="outline" onClick={()=>setRetryThread(n=>n+1)}>Reintentar</Button>
          </div>
        ) : (loading || loadedThread!==conversationId) && messages.length === 0 ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : messageGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12">
            <p className="text-sm text-muted-foreground">{t("noMessagesYet")}</p>
            <p className="text-xs text-muted-foreground">
              {t("sendTemplateHint")}
            </p>
          </div>
        ) : (
          <div className="space-y-2 sm:space-y-4">
            {hasOlderMessages && onOlderMessagesLoaded && (
              <div className="flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadOlderMessages()}
                  disabled={loadingOlder}
                >
                  {loadingOlder ? t("loadingOlder") : t("loadOlder")}
                </Button>
              </div>
            )}
            {messageGroups.map((group) => (
              <div key={group.date}>
                {/* Date separator */}
                <div className="mb-1.5 flex items-center justify-center sm:mb-4">
                  <span className="rounded-full bg-muted px-3 py-1 text-[10px] font-medium text-muted-foreground">
                    {chatDateSeparator(group.date)}
                  </span>
                </div>
                {/* Messages */}
                <div className="space-y-1 sm:space-y-2">
                  {group.items.map((item) => {
                    if(item.kind==="note")return <div key={"note-"+item.note.id} className="flex justify-center"><div className="crm-internal-note max-w-[92%] rounded-lg px-3 py-2 text-xs"><div className="flex items-center gap-2 font-semibold"><LockKeyhole className="size-3"/>Nota CRM · Interna<span className="ml-auto font-normal">{chatTime(item.date)}</span></div><NoteContent value={item.note.note_text}/></div></div>;
                    const msg=item.msg;
                    const parent = msg.reply_to_message_id
                      ? messagesById.get(msg.reply_to_message_id)
                      : null;
                    const reply = parent
                      ? {
                          authorLabel:
                            parent.sender_type === "agent" || parent.sender_type === "bot"
                              ? t("me") 
                              : displayPhone(contact?.name || contact?.phone) || t("unknown"),
                          preview: buildReplyPreview(parent, tQuote),
                        }
                      : null;
                    const msgReactions = reactionsByMessageId.get(msg.id);
                    // Toggle is computed at the call site — no extra hook.
                    const handlePillToggle = (emoji: string) => {
                      const current = businessReactionOn(msgReactions, msg.id);
                      const next = current?.emoji === emoji ? "" : emoji;
                      void postReaction(msg.id, next);
                    };
                    return (
                      <MessageActions
                        key={msg.id}
                        message={msg}
                        onReply={() => handleStartReply(msg)}
                        onReact={(emoji) => {
                          if (emoji) void postReaction(msg.id, emoji);
                        }}
                      >
                        <MessageBubble
                          message={msg}
                          template={
                            msg.content_type === "template"
                              ? matchMessageTemplate(msg, sentTemplates)
                              : null
                          }
                          reply={reply}
                          reactions={msgReactions}
                          onToggleReaction={handlePillToggle}
                          onOpenMedia={handleMediaChange}
                        />
                      </MessageActions>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* AI auto-reply banner — take over an active bot, or resume it
          after a handoff. Renders nothing unless the account has
          auto-reply configured. */}
      <AiThreadBanner
        conversationId={conversation.id}
        disabled={conversation.ai_autoreply_disabled ?? false}
        handoffSummary={conversation.ai_handoff_summary}
        assignedAgentId={assignedAgentId}
        currentUserId={user?.id}
        onChange={(patch) => {
          if ("assigned_agent_id" in patch) {
            onAssignChange(conversation.id, patch.assigned_agent_id ?? null);
          }
        }}
      />

      {/* Messaging from CRM is disabled for this personal-number workflow. */}
      {USE_PERSONAL_WHATSAPP_ONLY ? <div className="z-20 flex shrink-0 items-center justify-center gap-2 border-t border-border bg-card px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] text-center sm:px-3 sm:py-2"><p className="hidden text-xs text-muted-foreground sm:block">Respondé desde tu WhatsApp y guardá las novedades en las notas.</p>{phoneNumber && <a href={`https://wa.me/${phoneNumber.replace(/\D/g,'')}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground sm:w-auto sm:text-sm">Abrir en mi WhatsApp</a>}</div> : (!conversation.last_inbound_at && loadedThread!==conversationId && !messages.some(m=>m.conversation_id===conversationId&&m.sender_type==="customer")) ? <div className="shrink-0 border-t border-border bg-card p-3 text-center text-xs text-muted-foreground">{failedThread===conversationId?"No se pudo verificar la sesión. Reintentá la carga del chat.":"Verificando sesión de WhatsApp…"}</div> : <MessageComposer
        key={conversation.id}
        conversationId={conversation.id}
        contactId={contact.id}
        onAddAudioNote={async file=>{if(!user||!accountId)return false;if(file.size>16*1024*1024){toast.error("El audio supera 16 MB");return false;}const client=createClient();const ext=(file.name.split(".").pop()||"ogg").replace(/[^a-z0-9]/gi,"");const path=`account-${accountId}/${contact.id}/${crypto.randomUUID()}.${ext}`;try{const {error}=await client.storage.from("private-note-audio").upload(path,file,{contentType:file.type.split(";")[0]});if(error)throw error;const {error:noteError}=await client.from("contact_notes").insert({contact_id:contact.id,user_id:user.id,account_id:accountId,note_text:"audio-note:"+path});if(noteError){await client.storage.from("private-note-audio").remove([path]);throw noteError;}window.dispatchEvent(new Event("wacrm:contact-notes-changed"));toast.success("Audio guardado");return true;}catch{toast.error("No se pudo guardar el audio");return false;}}}
        onAddNote={async text=>{if(!user||!accountId){toast.error("Sesión no disponible");return false;}try{const {error}=await createClient().from("contact_notes").insert({contact_id:contact.id,user_id:user.id,account_id:accountId,note_text:text});if(error)throw error;window.dispatchEvent(new Event("wacrm:contact-notes-changed"));toast.success("Nota guardada");return true;}catch{toast.error("No se pudo guardar la nota");return false;}}}
        sessionExpired={sessionInfo.expired}
        onSend={handleSend}
        onSendMedia={handleSendMedia}
        onSendInteractive={handleSendInteractive}
        onOpenTemplates={handleOpenTemplates}
        replyTo={replyTo}
        onClearReply={() => setReplyTo(null)}
      />}

      <Dialog open={nameEditor} onOpenChange={setNameEditor}><DialogContent className="max-w-sm"><DialogHeader><DialogTitle>Editar nombre del cliente</DialogTitle></DialogHeader><form className="grid gap-3" onSubmit={async e=>{e.preventDefault();if(nameSaving)return;setNameSaving(true);try{if(await saveAlias(contact.id,nameDraft)){setNameEditor(false);toast.success("Nombre guardado");}else toast.error("No se pudo guardar el nombre");}catch{toast.error("No se pudo guardar el nombre");}finally{setNameSaving(false);}}}><input aria-label="Nombre visible" value={nameDraft} onChange={e=>setNameDraft(e.target.value)} maxLength={180} className="rounded-md border border-input bg-background p-2 text-sm"/><p className="text-xs text-muted-foreground">Nombre personalizado para tu usuario del CRM. No cambia el perfil de WhatsApp.</p><button disabled={nameSaving} className="rounded-md bg-primary p-2 text-primary-foreground">Guardar nombre</button></form></DialogContent></Dialog>
      <TemplatePicker
        open={templateModalOpen}
        onOpenChange={setTemplateModalOpen}
        onSelect={handleSendTemplate}
      />

      {/* Full-size viewer for the thread's images/videos. Renders nothing
          until a bubble opens it. */}
      <MediaLightbox
        items={mediaGallery}
        activeId={mediaMessageId}
        onActiveIdChange={handleMediaChange}
        contactLabel={contactDisplayName}
      />
    </ConversationThreadSurface>
  );
}
