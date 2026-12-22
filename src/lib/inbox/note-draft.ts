/** Browser-local drafts: each advisor, account, contact and edit target is isolated. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type DraftSnapshot = [string | null, boolean];
export const EMPTY_DRAFT = JSON.stringify([null, true]);
export function noteDraftKey(account?: string | null, user?: string | null, contact?: string | null, editId?: string | null) {
  return account && user && contact ? "wacrm:note-draft:v1:" + JSON.stringify([account, user, contact, editId ?? null]) : "";
}
export function createNoteDraftStore(storage: () => DraftStorage) {
  // Used only when browser storage is blocked or full; never pretend it is durable.
  const volatile = new Map<string, string | null>();
  const locks = new Set<string>();
  function read(key: string): DraftSnapshot {
    if (!key) return [null, true];
    if (volatile.has(key)) return [volatile.get(key) ?? null, false];
    try { return [storage().getItem(key), true]; }
    catch { return [null, false]; }
  }
  function write(key: string, value: string | null) {
    if (!key) return;
    try {
      if (value === null) storage().removeItem(key);
      else storage().setItem(key, value);
      volatile.delete(key);
    } catch { volatile.set(key, value); }
  }
  function clearIfUnchanged(key: string, expected: string | null) {
    if (!key || read(key)[0] !== expected) return false;
    write(key, null);
    return true;
  }
  function beginSave(key: string) {
    if (!key || locks.has(key)) return null;
    locks.add(key);
    return () => { locks.delete(key); };
  }
  return { read, write, clearIfUnchanged, beginSave };
}
