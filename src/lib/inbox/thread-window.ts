import type { Message } from "@/types";

export const THREAD_PAGE_SIZE = 80;
const MAX_WINDOWS = 40, MAX_BYTES = 8 * 1024 * 1024, MAX_ITEM = 1024 * 1024, TTL = 300_000;
export type ThreadWindow = { messages: Message[]; versions: Record<string,string>; dirty: boolean; at: number };
type Stored = ThreadWindow & { stamp: string; bytes: number };
export class ThreadWindowCache {
  private windows = new Map<string,Stored>();
  private revisions = new Map<string,number>();
  private epoch = 0;
  private sequence = 0;
  private bytes = 0;
  version(id: string) { return `${this.epoch}:${this.revisions.get(id) ?? 0}`; }
  private drop(id: string) {
    const old = this.windows.get(id);
    if (old) { this.bytes -= old.bytes; this.windows.delete(id); }
  }
  clear() { this.epoch++; this.windows.clear(); this.revisions.clear(); this.bytes = 0; }
  invalidate(id?: string, hard = false) {
    if (!id) { this.clear(); return; }
    this.revisions.set(id, ++this.sequence);
    if (this.revisions.size > 500) { this.clear(); return; }
    const old = this.windows.get(id);
    if (hard) this.drop(id);
    else if (old) this.windows.set(id, {...old, dirty: true});
  }
  get(id: string, stamp: string | null, now = Date.now()): ThreadWindow | undefined {
    const old = this.windows.get(id);
    if (!stamp || !old || old.stamp !== stamp || now - old.at >= TTL) { this.drop(id); return; }
    this.windows.delete(id); this.windows.set(id,old);
    return old;
  }
  save(id: string, stamp: string | null, revision: string, messages: Message[], versions: Record<string,string>, now = Date.now()) {
    if (!stamp || revision !== this.version(id) || messages.some(m => m.conversation_id !== id)) return;
    const bytes = JSON.stringify([messages,versions]).length * 2;
    if (bytes > MAX_ITEM) return;
    this.drop(id);
    this.windows.set(id,{stamp,messages,versions,dirty:false,at:now,bytes}); this.bytes += bytes;
    while (this.windows.size > MAX_WINDOWS || this.bytes > MAX_BYTES) {
      const key = this.windows.keys().next().value; if (key === undefined) break; this.drop(key);
    }
  }
  removeMessage(id: string, messageId: string) {
    const old = this.windows.get(id);
    if (!old) return;
    const versions = {...old.versions}; delete versions[messageId];
    this.windows.set(id,{...old,messages:old.messages.filter(m=>m.id!==messageId),versions,dirty:true});
  }
}

export class ThreadAccessError extends Error {}
export function resolveThreadDelta(conversationId: string, previous: ThreadWindow | undefined, raw: unknown) {
  const result = raw as {authorized?:unknown; manifest?:unknown; fresh?:unknown} | null;
  if (result?.authorized === false) throw new ThreadAccessError("La conversación ya no está disponible.");
  if (result?.authorized !== true || !Array.isArray(result.manifest) || !Array.isArray(result.fresh))
    throw new Error("Invalid message delta");
  const rows = new Map((previous?.messages ?? []).map(m=>[m.id,m]));
  for (const row of result.fresh as Message[]) {
    if (!row || row.conversation_id !== conversationId || typeof row.id !== "string") throw new Error("Invalid message row");
    rows.set(row.id,row);
  }
  const versions: Record<string,string> = {};
  const messages: Message[] = [];
  for (const entry of result.manifest) {
    if (!entry || typeof entry.id !== "string" || typeof entry.version !== "string" || !rows.has(entry.id))
      throw new Error("Incomplete message delta");
    if (Object.hasOwn(versions,entry.id)) throw new Error("Duplicate message delta");
    versions[entry.id] = entry.version; messages.push(rows.get(entry.id)!);
  }
  messages.reverse();
  const oldest = messages[0]?.created_at;
  const removedIds = (previous?.messages ?? []).filter(m=>!Object.hasOwn(versions,m.id)&&(!oldest||m.created_at>=oldest)).map(m=>m.id);
  return {messages,versions,removedIds};
}
