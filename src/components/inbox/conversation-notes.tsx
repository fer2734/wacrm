"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Save, StickyNote, X } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import type { ContactNote } from "@/types";
import {useContactNotes} from "@/hooks/use-contact-notes";
import {useNoteDraft} from "@/hooks/use-note-draft";
import { NoteContent } from "./note-content";

export function ConversationNotes({ contactId, editSignal = 0, infoToggle, onNotesChange }: { contactId: string; editSignal?: number; infoToggle?: React.ReactNode; onNotesChange?: (notes:ContactNote[])=>void }) {
  const { user, accountId } = useAuth();
  const {notes,loading}=useContactNotes(contactId);
  useEffect(()=>{onNotesChange?.(notes);},[notes,onNotesChange]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const noteDraft = useNoteDraft(accountId, user?.id, contactId, editingId);
  const draft = noteDraft.value ?? (editingId ? notes.find(note => note.id === editingId)?.note_text ?? "" : "");
  const [saving, setSaving] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const previousEditSignal = useRef(editSignal);

  useEffect(() => {
    if (editSignal > previousEditSignal.current) {
      setEditingId(null);
      setAdding(true);
      setMobileExpanded(false);
    }
    previousEditSignal.current = editSignal;
  }, [editSignal]);

  useEffect(() => {
    if (adding || editingId) input.current?.focus();
  }, [adding, editingId]);

  function newNote() {
    setEditingId(null);
    setAdding(true);
    setMobileExpanded(false);
  }

  function editNote(note: ContactNote) {
    setAdding(false);
    setEditingId(note.id);
    setMobileExpanded(false);
  }

  function cancel() {
    setEditingId(null);
    setAdding(false);
  }

  async function save() {
    if (!user || !accountId || !draft.trim() || saving) return;
    const release = noteDraft.beginSave();
    if (!release) return;
    setSaving(true);
    try {
      if (editingId) {
        const { data, error } = await createClient().from("contact_notes")
          .update({ note_text: draft.trim() })
          .eq("id", editingId).eq("contact_id", contactId)
          .select("id").maybeSingle();
        if (error || !data) {
          toast.error("No se pudo actualizar la nota");
          return;
        }
      } else {
        const { error } = await createClient().from("contact_notes").insert({
          contact_id: contactId, account_id: accountId, user_id: user.id, note_text: draft.trim()
        });
        if (error) {
          toast.error("No se pudo guardar la nota");
          return;
        }
      }
      noteDraft.clearIfUnchanged(noteDraft.value);
      cancel();
      window.dispatchEvent(new Event("wacrm:contact-notes-changed"));
      toast.success("Nota guardada");
    } catch {
      toast.error("No se pudo guardar la nota");
    } finally {
      release();
      setSaving(false);
    }
  }

  const formOpen = adding || editingId !== null;

  return (
    <section className="shrink-0 border-b border-border bg-card px-2 py-0.5" aria-label="Notas de seguimiento">
      <div className="flex items-center gap-2">
        {infoToggle}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button type="button" onClick={() => setMobileExpanded(x => !x)}
            aria-expanded={mobileExpanded || formOpen} aria-label="Mostrar u ocultar notas del cliente"
            className="crm-compact-action flex items-center gap-1 rounded px-1 text-left text-[11px] font-semibold text-foreground hover:bg-muted sm:text-xs">
            <StickyNote className="size-3.5 shrink-0 text-muted-foreground" />
            <span>Notas ({notes.length}) {mobileExpanded || formOpen ? "▴" : "▾"}</span>
          </button>
          <button type="button" onClick={newNote}
            className="crm-compact-action inline-flex min-h-7 items-center gap-1 rounded-md border border-border px-1.5 text-[11px] font-medium hover:bg-muted sm:text-xs">
            <Plus className="size-3.5" /> Nueva
          </button>
        </div>
      </div>
      <div className={mobileExpanded || formOpen ? "block" : "hidden"}>
      {notes.length > 1 && (
        <button type="button" onClick={() => setShowAll(v => !v)}
          className="my-1 text-[11px] font-medium text-primary underline">
          {showAll ? "Ver menos" : "Ver todas (" + notes.length + ")"}
        </button>
      )}
      {loading ? (
        <p className="mt-1 text-xs text-muted-foreground">Cargando notas...</p>
      ) : notes.length === 0 && !formOpen ? (
        <button type="button" onClick={newNote} className="mt-1 text-left text-xs text-muted-foreground hover:text-foreground">
          Sin notas. Tocá para agregar una.
        </button>
      ) : (
        <div className="mt-1 max-h-40 space-y-1 overflow-y-auto">
          {(showAll ? notes : notes.slice(0, 1)).map(note => (
            <div key={note.id} className="flex items-start justify-between gap-2 rounded-md bg-muted/50 px-2 py-1.5">
              <div className="min-w-0 flex-1">
                <NoteContent value={note.note_text} textSize="text-sm" />
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {note.created_at ? new Date(note.created_at).toLocaleString("es-AR") : ""}
                </p>
              </div>
              <button type="button" disabled={note.note_text.startsWith("audio-note:")} title="Editar nota" aria-label="Editar nota" onClick={() => editNote(note)}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-primary hover:bg-muted">
                <Pencil className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      {formOpen && (
        <div className="mt-2 space-y-2">
          <label className="block text-xs font-medium" htmlFor="chat-note-editor">
            {editingId ? "Editar nota" : "Nueva nota"}
          </label>
          <textarea id="chat-note-editor" ref={input} value={draft}
            onChange={event => noteDraft.setValue(event.target.value)} disabled={!noteDraft.ready || saving}
            placeholder="Escribí la novedad del cliente..." rows={3} maxLength={10000}
            className="min-h-16 w-full resize-y rounded-md border border-input bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <div className="flex flex-wrap items-center justify-end gap-2">
          {noteDraft.value !== null && <p role="status" className="mr-auto text-[11px] text-muted-foreground">{noteDraft.persistent ? "Borrador autoguardado" : "Borrador no persistente. Guardalo antes de salir."}</p>}
            <button type="button" onClick={cancel} disabled={saving}
              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border px-2 text-xs hover:bg-muted">
              <X className="size-3.5" /> Cerrar
            </button>
            <button type="button" onClick={() => void save()} disabled={!noteDraft.ready || saving || !draft.trim()}
              className="inline-flex min-h-8 items-center gap-1 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">
              <Save className="size-3.5" /> {saving ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </div>
      )}
      </div>
    </section>
  );
}
