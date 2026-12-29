import { useSyncExternalStore } from "react";
import { wikiEditor, noteSelectionVersion, watchNoteSelection, type NoteRange } from "@/lib/wiki-editors";

/** The selected text of one note, kept up to date. Null when nothing is selected. */
export function useNoteSelection(paneId: string, path: string, draft: string): (NoteRange & { text: string }) | null {
  useSyncExternalStore(watchNoteSelection, noteSelectionVersion);
  const range = path ? wikiEditor(paneId, path)?.selection() : null;
  const text = range ? draft.slice(range.start, range.end) : "";
  return range && text.trim() ? { ...range, text } : null;
}
