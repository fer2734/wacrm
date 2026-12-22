"use client";

import { useCallback, useSyncExternalStore } from "react";
import { createNoteDraftStore, EMPTY_DRAFT, noteDraftKey, type DraftSnapshot } from "@/lib/inbox/note-draft";

const store = createNoteDraftStore(() => window.localStorage);
const EVENT = "wacrm:note-draft-changed";
const serverSnapshot = () => EMPTY_DRAFT;

export function useNoteDraft(accountId?: string | null, userId?: string | null, contactId?: string | null, editId?: string | null) {
  const key = noteDraftKey(accountId, userId, contactId, editId);
  const subscribe = useCallback((refresh: () => void) => {
    const onLocal = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) refresh();
    };
    window.addEventListener(EVENT, onLocal);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onLocal);
      window.removeEventListener("storage", onStorage);
    };
  }, [key]);
  const snapshot = useCallback(() => JSON.stringify(store.read(key)), [key]);
  const [value, persistent] = JSON.parse(useSyncExternalStore(subscribe, snapshot, serverSnapshot)) as DraftSnapshot;
  const setValue = useCallback((text: string) => {
    if (!key) return;
    store.write(key, !editId && text === "" ? null : text);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
  }, [key, editId]);
  const clearIfUnchanged = useCallback((expected: string | null) => {
    if (store.clearIfUnchanged(key, expected)) window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
  }, [key]);
  const beginSave = useCallback(() => store.beginSave(key), [key]);
  return { value, persistent, ready: !!key, setValue, clearIfUnchanged, beginSave };
}
