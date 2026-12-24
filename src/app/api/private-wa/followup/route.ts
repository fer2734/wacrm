import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0" };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const fail = (error: string, status: number) => reply({ error }, status);
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const clean = (value: unknown, max = 180) => typeof value === "string" ? value.trim().slice(0, max) : "";
const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const closed = (stage: string) => /no interesado|venta concretada|venta cerrada|no contactar|no interesad[oa]/.test(norm(stage));
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const directChat = /^\d+@(c\.us|lid|s\.whatsapp\.net)$/;
const localEngine = "http://valle-seguimiento-local:8080/recommend";

type Message = { message_id: string; from_me: boolean; body: string | null; kind: string };
type Transcript = { source_key: string; original_text: string; corrected_text: string | null };
type Result = { action: string; message: string | null; requiresReview: true; missingAudio: number };
const cache = new Map<string, { expires: number; result: Result }>();
const ttl = 15 * 60 * 1000;

export async function POST(req: Request) {
  try {
    if (req.headers.get("sec-fetch-site") === "cross-site" || !req.headers.get("content-type")?.startsWith("application/json"))
      return fail("Solicitud inválida.", 400);
    const ctx = await getCurrentAccount();
    if (ctx.role !== "agent") return fail("WhatsApp privado está disponible únicamente para asesores.", 403);
    if (!checkRateLimit("private-followup:" + ctx.accountId + ":" + ctx.userId, { limit: 8, windowMs: 60000 }).success)
      return fail("Demasiadas solicitudes. Probá nuevamente en un minuto.", 429);
    const raw = await req.text();
    if (raw.length > 2048) return fail("Solicitud inválida.", 400);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return fail("Solicitud inválida.", 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Solicitud inválida.", 400);
    const inboxId = clean(body.inboxId), linked = clean(body.linkedNumber), chatId = clean(body.chatId);
    if (!uuid.test(inboxId) || !/^\d{8,18}$/.test(linked) || !directChat.test(chatId))
      return fail("Seleccioná un chat individual de tu bandeja privada.", 400);

    const db = ctx.supabase;
    const { data: inbox, error: inboxError } = await db.from("private_wa_inboxes")
      .select("id,linked_number,history_cleared_at").eq("id", inboxId)
      .eq("account_id", ctx.accountId).eq("user_id", ctx.userId).maybeSingle();
    if (inboxError || !inbox || inbox.linked_number !== linked) return fail("Bandeja no disponible.", 403);

    const scope = { account_id: ctx.accountId, user_id: ctx.userId, linked_number: linked, chat_id: chatId };
    let chatQuery = db.from("private_wa_chats").select("name,alias,stage,stage_confirmed,archived,bot_state").match(scope);
    if (inbox.history_cleared_at) chatQuery = chatQuery.gt("last_message_at", inbox.history_cleared_at);
    const { data: chat, error: chatError } = await chatQuery.maybeSingle();
    if (chatError || !chat) return fail("Chat no disponible.", 404);
    const stop = () => reply({ action: "NO_CONTACTAR", message: null, requiresReview: true, missingAudio: 0 });
    const localStage = chat.stage_confirmed ? clean(chat.stage) : "";
    if (chat.archived || closed(localStage)) return stop();

    // The existing CRM match RPC is account/owner/inbox scoped; only use its stage, not notes, contact IDs or other private data.
    const match = await db.rpc("private_wa_crm_matches", { p_inbox: inboxId, p_chat: chatId });
    if (match.error) return fail("No se pudo comprobar la etapa comercial. Probá de nuevo.", 503);
    const matches = Array.isArray(match.data) ? match.data : [];
    if (matches.some(row => closed(clean(row?.stage_name)))) return stop();
    const matched = matches.find(row => row?.stage_name);
    const stage = clean(matched?.stage_name) || localStage || "Sin estado";

    let query = db.from("private_wa_messages").select("message_id,from_me,body,kind,sent_at")
      .match(scope).in("kind", ["chat", "ptt", "audio"]);
    if (inbox.history_cleared_at) query = query.gt("sent_at", inbox.history_cleared_at);
    const { data, error } = await query.order("sent_at", { ascending: false }).order("message_id", { ascending: false }).limit(24);
    if (error) return fail("No se pudo leer el historial del chat.", 503);
    const recent = (data || []) as Message[];
    if (!recent.length) return fail("No hay mensajes recientes para analizar.", 422);
    const isAudio = (m: Message) => m.kind === "ptt" || m.kind === "audio";
    const keys = (m: Message) => {
      const source = JSON.stringify(["private", inboxId, linked, chatId, m.message_id]);
      return [hash("small-es-valle-v3\n" + source), hash(source)];
    };
    const audio = recent.filter(isAudio);
    const saved = new Map<string, Transcript>();
    if (audio.length) {
      const transcripts = await db.from("audio_transcriptions").select("source_key,original_text,corrected_text")
        .eq("account_id", ctx.accountId).eq("user_id", ctx.userId).in("source_key", audio.flatMap(keys));
      if (transcripts.error) return fail("No se pudieron consultar las transcripciones.", 503);
      for (const row of (transcripts.data || []) as Transcript[]) saved.set(row.source_key, row);
    }
    const transcription = (m: Message) => {
      const [current, legacy] = keys(m);
      const row = saved.get(current) || saved.get(legacy);
      return clean(row?.corrected_text ?? row?.original_text, 400);
    };
    const latestCustomer = recent.find(m => !m.from_me);
    if (latestCustomer && isAudio(latestCustomer) && !transcription(latestCustomer))
      return fail("Transcribí el último audio del cliente y volvé a intentar, así no omitimos su respuesta.", 422);
    const missingAudio = audio.filter(m => !transcription(m)).length;
    const messages = [...recent].reverse().flatMap(m => {
      const body = isAudio(m) ? transcription(m) : clean(m.body, 400);
      return body ? [{ fromMe: m.from_me, body }] : [];
    });
    if (!messages.length) return fail("No hay texto disponible para analizar.", 422);

    const vars = chat.bot_state?.vars || {};
    const first = clean(vars.nombre || chat.alias || chat.name).split(/\s+/)[0] || "";
    const name = /^[\p{L}][\p{L}'’-]{1,29}$/u.test(first) ? first : "";
    const vehicle = clean(vars.vehiculo) || [clean(vars.marca), clean(vars.modelo), clean(vars.anios || vars.year)].filter(Boolean).join(" ");
    const currentVehicle = clean(vars.vehiculo_actual) || [clean(vars.marca_usado), clean(vars.modelo_usado), clean(vars.anio_usado)].filter(Boolean).join(" ");
    const input = { name, vehicle, currentVehicle, stage, archived: false, doNotContact: false,
      lastCustomerMessage: [...messages].reverse().find(m => !m.fromMe)?.body || "", messages };
    // Cache only by the exact authorized owner, chat, history and inputs; any changed message or transcript invalidates it.
    const key = hash(JSON.stringify([ctx.accountId, ctx.userId, inboxId, linked, chatId, inbox.history_cleared_at,
      recent.map(m => m.message_id), input, missingAudio]));
    const old = cache.get(key);
    if (old && old.expires > Date.now()) return reply(old.result);
    const response = await fetch(localEngine, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input), cache: "no-store", signal: AbortSignal.timeout(65000) }).catch(() => null);
    if (!response) return fail("La IA local no está disponible en este momento. Probá nuevamente.", 503);
    if (response.status === 429) return fail("La IA local está ocupada. Probá nuevamente en unos segundos.", 429);
    if (!response.ok) return fail("No se pudo generar el seguimiento.", 502);
    const generated = await response.json().catch(() => null);
    if (!generated || typeof generated.action !== "string" || (generated.message !== null && typeof generated.message !== "string"))
      return fail("La IA devolvió una respuesta inválida.", 502);
    const result: Result = { action: clean(generated.action, 60),
      message: generated.action === "NO_CONTACTAR" ? null : clean(generated.message, 1200) || null,
      requiresReview: true, missingAudio };
    for (const [id, entry] of cache) if (entry.expires <= Date.now()) cache.delete(id);
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(key, { expires: Date.now() + ttl, result });
    return reply(result);
  } catch (e) {
    return toErrorResponse(e);
  }
}
