import { VaultFiles } from "./VaultFiles";
import { useCallback, useContext, useLayoutEffect, useState, type RefObject } from "react";
import { scaledPx, useZoomLevel } from "@/lib/zoom";
import { findHeading } from "@/lib/markdown-links";
import { OpenWikiLink } from "./LinkDialog";
import type { VaultNote } from "@/lib/wiki-index";
import type { VaultSettings } from "@/lib/wiki-vault";
import { joinPath, projectKey } from "@/lib/paths";
import { aliasIndex, resolveNoteLink, slashPath, toggleTaskLine } from "@/lib/wiki-links";
import { wikiFonts } from "./settings";
import { LivePreview } from "./LivePreview";
import { NoteMarkdown } from "./NoteMarkdown";
import { MarkdownFolds } from "../Editor/MarkdownSection";

type Props = {
  root: RefObject<HTMLDivElement | null>;
  id: string;
  paneId: string;
  path: string;
  text: string;
  notes: VaultNote[];
  fontSize?: number;
  live?: boolean;
  heading?: string;
  settings: Pick<VaultSettings, "showFrontmatter" | "showUnresolvedLinks" | "foldHeadings" | "createMissingNotes" | "hoverPreview" | "showProperties" | "fontFamily">;
  onChange?: (text: string) => void;
  onOpenPath: (path: string, heading?: string) => void;
  onCreateNote: (name: string) => void;
  onError?: (message: string) => void;
  onHoverNote?: (note: VaultNote | null, x: number, y: number, open?: boolean) => void;
  onHoverTag?: (tag: string | null, x: number, y: number, open?: boolean) => void;
  onInsertTemplate?: () => void;
};

export function NotePreview({ root, id, paneId, path, text, notes, fontSize, live, heading, settings, onChange, onOpenPath, onCreateNote, onError, onHoverNote, onHoverTag, onInsertTemplate }: Props) {
  const [folded, setFolded] = useState<ReadonlySet<number>>(() => new Set());
  const toggleFold = useCallback((line: number) => {
    setFolded(current => {
      const next = new Set(current);
      if (!next.delete(line)) next.add(line);
      return next;
    });
  }, []);
  const relative = notes.find(note => projectKey(note.absolute) === projectKey(path))?.path ?? slashPath(path);
  const files = useContext(VaultFiles);
  const openExternalLink = useContext(OpenWikiLink);
  const catalog = [...notes.map(note => note.path), ...files.paths];
  const aliases = aliasIndex(notes);

  function createNote(name: string) {
    if (!settings.createMissingNotes) {
      onError?.("Note not found: " + name);
      return;
    }
    onCreateNote(name);
  }

  function openHref(href: string) {
    const link = resolveNoteLink(relative, href, catalog, aliases);
    if (!link) {
      onError?.("Invalid or unsupported note link: " + href);
      return;
    }
    if (link.kind === "external") {
      void openExternalLink(link.href).catch(error => onError?.(String(error)));
      return;
    }
    if (link.kind === "heading") {
      onOpenPath(path, link.heading);
      return;
    }
    if (link.path) {
      const note = notes.find(item => item.path === link.path);
      if (note) onOpenPath(note.absolute, link.heading);
      else if (files.root && files.paths.includes(link.path)) onOpenPath(joinPath(files.root, link.path));
      return;
    }
    if (!settings.createMissingNotes) {
      onError?.("Note not found: " + link.target);
      return;
    }
    createNote(link.target);
  }

  function toggleTask(line: number) {
    onChange?.(toggleTaskLine(text, line));
  }

  // Follow a heading when navigating, without jumping back to it on every edit.
  useLayoutEffect(() => {
    if (!heading || !root.current) return;
    const headings = Array.from(root.current.querySelectorAll<HTMLElement>(":is(h1,h2,h3,h4,h5,h6):not([data-toc-title])"));
    findHeading(headings, heading)?.scrollIntoView({ block: "start" });
    if (heading.startsWith("^")) {
      const block = Array.from(root.current.querySelectorAll<HTMLElement>("[data-md-start]")).find(node => node.textContent?.includes(heading));
      block?.scrollIntoView({ block: "start" });
    }
  }, [heading, path, Boolean(text)]);

  const zoom = useZoomLevel();
  const noteStyle = {
    fontFamily: wikiFonts[settings.fontFamily],
    fontSize: fontSize ? scaledPx(fontSize, zoom) : undefined,
  };
  if (live && onChange) {
    return (
      <div id={id} ref={root} className="min-h-0 flex-1 overflow-auto leading-normal" style={noteStyle}>
        <LivePreview
          id={id + "-live"}
          paneId={paneId}
          path={path}
          text={text}
          notes={notes}
          showFrontmatter={settings.showFrontmatter}
          showUnresolvedLinks={settings.showUnresolvedLinks}
          folded={settings.foldHeadings ? folded : undefined}
          onToggleFold={toggleFold}
          hoverPreview={settings.hoverPreview}
          onChange={onChange}
          onOpenUrl={openHref}
          onOpenPath={onOpenPath}
          onCreateNote={createNote}
          onHoverNote={onHoverNote}
          onHoverTag={onHoverTag}
          onInsertTemplate={onInsertTemplate}
        />
      </div>
    );
  }

  return (
    <div id={id} ref={root} className="min-h-0 flex-1 overflow-auto px-6 py-4 leading-normal outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-500" style={noteStyle}>
      <MarkdownFolds.Provider value={settings.foldHeadings ? { id, folded, toggle: toggleFold, offset: 0, continues: false } : null}>
        <NoteMarkdown
          id={id + "-read"}
          path={path}
          text={text}
          notes={notes}
          showFrontmatter={settings.showFrontmatter}
          showUnresolvedLinks={settings.showUnresolvedLinks}
          hoverPreview={settings.hoverPreview}
          onOpenUrl={openHref}
          onOpenPath={onOpenPath}
          onCreateNote={createNote}
          onToggleTask={onChange ? toggleTask : undefined}
          onHoverNote={onHoverNote}
          onHoverTag={onHoverTag}
        />
      </MarkdownFolds.Provider>
      {!text.trim() && <p id={id + "-empty"} className="text-zinc-500">This note is empty.</p>}
    </div>
  );
}
