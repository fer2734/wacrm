import { describe, expect, it } from "vitest";
import { createNoteDraftStore, noteDraftKey } from "./note-draft";

describe("note drafts", () => {
  const key = noteDraftKey("account", "advisor", "contact");
  it("recovers drafts on reopening and isolates contact, advisor and edit target", () => {
    const entries = new Map<string, string>();
    const storage = () => ({ getItem: (k: string) => entries.get(k) ?? null, setItem: (k: string, v: string) => { entries.set(k,v); }, removeItem: (k: string) => { entries.delete(k); } });
    const first = createNoteDraftStore(storage);
    first.write(key, "Pendiente de llamada");
    const reopened = createNoteDraftStore(storage);
    expect(reopened.read(key)).toEqual(["Pendiente de llamada", true]);
    expect(reopened.read(noteDraftKey("account","advisor","other"))).toEqual([null,true]);
    expect(reopened.read(noteDraftKey("account","other","contact"))).toEqual([null,true]);
    expect(reopened.read(noteDraftKey("other","advisor","contact"))).toEqual([null,true]);
    expect(reopened.read(noteDraftKey("account","advisor","contact","note-id"))).toEqual([null,true]);
    expect(reopened.clearIfUnchanged(key, "previous text")).toBe(false);
    expect(reopened.clearIfUnchanged(key, "Pendiente de llamada")).toBe(true);
    expect(first.read(key)).toEqual([null,true]);
  });
  it("retains drafts in memory when storage fails and reports nonpersistent state", () => {
    const blocked = createNoteDraftStore(() => { throw Error("blocked"); });
    blocked.write(key, "Retener");
    expect(blocked.read(key)).toEqual(["Retener",false]);
    blocked.clearIfUnchanged(key,"Retener");
    expect(blocked.read(key)).toEqual([null,false]);
  });
  it("locks a draft while saving to prevent duplicate notes in the same tab", () => {
    const store = createNoteDraftStore(() => { throw Error("blocked"); });
    const release = store.beginSave(key);
    expect(release).not.toBeNull();
    expect(store.beginSave(key)).toBeNull();
    release?.();
    expect(store.beginSave(key)).not.toBeNull();
  });
});
