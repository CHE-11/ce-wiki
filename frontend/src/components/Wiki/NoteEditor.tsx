import { VaultFiles } from "./VaultFiles";
import { wikiMatches, wikiQuery, type WikiMatch } from "@/lib/wiki-completion";
import { useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { confirm } from "@tauri-apps/plugin-dialog";
import { ArrowLeft, ArrowRight, ClipboardPaste, Columns2, Copy, Eye, FileCode2, FilePenLine, Network, Pencil, Plus, Save, Scissors, Search, X, type LucideIcon } from "lucide-react";
import { PdfPreview } from "../Editor/PdfPreview";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "../ContextMenu";
import { Splitter } from "../Splitter";
import { cn } from "@/lib/cn";
import { observeResize } from "@/lib/observe-resize";
import { standaloneDocument, openChange } from "@/lib/git-client";
import { monaco, setupMonaco } from "@/lib/monaco/setup";
import { BASE_EDITOR_OPTIONS, editorOptions } from "@/lib/monaco/options";
import { MONACO_THEME } from "@/lib/monaco/theme";
import { fileName, isPdfPath, relativeTo } from "@/lib/paths";
import { mediaInfo } from "@/lib/media-types";
import { MediaPreviewButton } from "./MediaPreviewButton";
import { readState, writeState } from "@/lib/workspace-state";
import { readBinaryFile } from "@/lib/workbench-client";
import { useSettings } from "@/lib/stores/settings";
import { readZoom, useZoomLevel } from "@/lib/zoom";
import { GRAPH_TAB } from "@/lib/wiki-layout";
import { syncWikiScroll } from "@/lib/wiki-scroll";
import { bindNoteDrop, previewDropOffset, type NoteDropHandler } from "@/lib/wiki-drop";
import { wikiShortcutLabel } from "@/lib/wiki-shortcuts";
import { startWikiTabGesture, useWikiStripDrop, useWikiTabDragging } from "@/lib/wiki-tab-drag";
import { bindWikiTabScroll } from "@/lib/wiki-nav";
import type { EditorSettings, StandaloneDocument } from "../../../../types/git";
import type { NoteView, VaultSettings } from "@/lib/wiki-vault";
import type { VaultNote } from "@/lib/wiki-index";
import { isVaultNote, noteTitle, parseFrontmatter } from "@/lib/wiki-links";
import { changedRange, insertNoteBlock, noteSelectionChanged, registerNoteEditor, type NoteRange } from "@/lib/wiki-editors";
import { NoteActions } from "./NoteActions";
import { NotePreview } from "./NotePreview";
import { NoteProperties } from "./NoteProperties";
import type { VaultNote as HoverNote } from "@/lib/wiki-index";

export type NoteDocument = StandaloneDocument & {
  draft: string;
  error?: string;
  saving?: boolean;
};

const navButton = "inline-flex size-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-400";
const viewModes = [
  { value: "source", label: "Source", icon: FileCode2 },
  { value: "live", label: "Live Preview", icon: FilePenLine },
  { value: "preview", label: "Reading", icon: Eye },
  { value: "split", label: "Split source and reading", icon: Columns2 },
] as const satisfies readonly { value: NoteView; label: string; icon: LucideIcon }[];
const fileUri = (paneId: string, path: string) => monaco.Uri.from({ scheme: "wiki", path: "/" + paneId + "/" + path.replaceAll("\\", "/") });

const wikiModels = new WeakMap<monaco.editor.ITextModel, { current: { notes: VaultNote[]; matches: readonly WikiMatch[] } }>();
let wikiProvider: monaco.IDisposable | null = null;

function ensureWikiCompletions() {
  if (wikiProvider) return;
  wikiProvider = monaco.languages.registerCompletionItemProvider("markdown", {
    triggerCharacters: ["[", "#"],
    provideCompletionItems(model, position) {
      const data = wikiModels.get(model)?.current;
      if (!data) return { suggestions: [] };
      const content = model.getLineContent(position.lineNumber);
      const line = content.slice(0, position.column - 1);
      const wiki = wikiQuery(content, position.column - 1);
      if (wiki) {
        const range = new monaco.Range(position.lineNumber, wiki.start + 1, position.lineNumber, wiki.end + 1);
        if (wiki.headingOf != null) {
          const name = wiki.headingOf.trim().toLowerCase();
          const note = data.notes.find(item => item.title.toLowerCase() === name || item.path.toLowerCase() === name)
            ?? data.notes.find(item => item.path.toLowerCase().includes(name));
          return { suggestions: (note?.headings ?? []).map(({ text }) => ({
            label: text, kind: monaco.languages.CompletionItemKind.Reference, insertText: text + wiki.suffix, range,
          })) };
        }
        return {
          incomplete: true,
          suggestions: wikiMatches(data.matches, wiki.query, 80).map(item => ({
            label: { label: item.label, description: item.path },
            kind: monaco.languages.CompletionItemKind.File,
            filterText: wiki.query + " " + item.search,
            insertText: item.target + wiki.suffix,
            range,
          })),
        };
      }
      const tag = /#([\p{L}\p{N}_/-]*)$/u.exec(line);
      if (!tag) return { suggestions: [] };
      const start = position.column - tag[1].length;
      const tags = [...new Set(data.notes.flatMap(note => note.tags))];
      return {
        suggestions: tags.map(item => ({
          label: "#" + item,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: item,
          range: { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: start, endColumn: position.column },
        })),
      };
    },
  });
}

function languageOf(path: string) {
  if (isVaultNote(path)) return "markdown";
  if (/\.json$/i.test(path)) return "json";
  if (/\.tsx?$/i.test(path)) return "typescript";
  if (/\.jsx?$/i.test(path)) return "javascript";
  if (/\.css$/i.test(path)) return "css";
  if (/\.html?$/i.test(path)) return "html";
  return undefined;
}

export function isNoteDirty(doc: NoteDocument) {
  return doc.draft !== doc.file.text;
}

function noteEditorOptions(settings: VaultSettings): EditorSettings {
  return {
    ...useSettings.getState().editor,
    fontSize: settings.editorFontSize,
    wordWrap: settings.wordWrap,
    minimap: settings.minimap,
    lineNumbers: settings.showLineNumbers ? "on" : "off",
    tabSize: settings.tabSize,
    insertSpaces: settings.insertSpaces,
  };
}

/** Replaces text as its own undo step. */
function replaceInModel(model: monaco.editor.ITextModel, range: NoteRange, text: string) {
  const start = model.getPositionAt(range.start);
  const end = model.getPositionAt(range.end);
  model.pushStackElement();
  model.pushEditOperations([], [{ range: monaco.Range.fromPositions(start, end), text }], () => null);
  model.pushStackElement();
}

function TextEditor({ instance, paneId, path, draft, notes, settings, onChange, onContextMenu }: {
  instance: RefObject<monaco.editor.IStandaloneCodeEditor | null>;
  notes: VaultNote[];
  paneId: string;
  path: string;
  draft: string;
  settings: VaultSettings;
  onChange: (text: string) => void;
  onContextMenu: (x: number, y: number) => void;
}) {
  const { matches } = useContext(VaultFiles);
  const wiki = useRef({ notes, matches });
  wiki.current = { notes, matches };
  const host = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const onContextMenuRef = useRef(onContextMenu);
  const settingsRef = useRef(settings);
  const zoom = useZoomLevel();
  const appSettings = useSettings(state => state.editor);
  onChangeRef.current = onChange;
  onContextMenuRef.current = onContextMenu;
  settingsRef.current = settings;
  useLayoutEffect(() => {
    setupMonaco();
    ensureWikiCompletions();
    const uri = fileUri(paneId, path);
    const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(draft, languageOf(path), uri);
    wikiModels.set(model, wiki);
    if (model.getValue() !== draft) model.setValue(draft);
    const editor = monaco.editor.create(host.current!, {
      ...BASE_EDITOR_OPTIONS, ...editorOptions(noteEditorOptions(settingsRef.current), readZoom(), path),
      model, theme: MONACO_THEME, automaticLayout: true, contextmenu: false,
    });
    instance.current = editor;
    const key = "knowledge-view:" + paneId + ":" + path;
    const view = readState<ReturnType<typeof editor.saveViewState>>(key, null);
    if (view) editor.restoreViewState(view);
    const changed = editor.onDidChangeModelContent(() => onChangeRef.current(model.getValue()));
    const remember = () => writeState(key, editor.saveViewState());
    const scroll = editor.onDidScrollChange(remember);
    const cursor = editor.onDidChangeCursorPosition(remember);
    const selection = editor.onDidChangeCursorSelection(noteSelectionChanged);
    const menu = editor.onContextMenu(event => {
      event.event.preventDefault();
      event.event.stopPropagation();
      onContextMenuRef.current(event.event.posx, event.event.posy);
    });
    const unregister = registerNoteEditor(paneId, {
      path,
      focused: () => editor.hasTextFocus(),
      selection: () => {
        const range = editor.getSelection();
        return range && !range.isEmpty() ? { start: model.getOffsetAt(range.getStartPosition()), end: model.getOffsetAt(range.getEndPosition()) } : null;
      },
      caret: () => {
        const position = editor.getPosition();
        return position ? model.getOffsetAt(position) : null;
      },
      replaceRange: (range, text) => replaceInModel(model, range, text),
    });
    editor.focus();
    return () => {
      unregister();
      changed.dispose();
      scroll.dispose();
      cursor.dispose();
      selection.dispose();
      menu.dispose();
      instance.current = null;
      editor.dispose();
      model.dispose();
    };
  }, [instance, paneId, path]);
  useEffect(() => {
    const editor = instance.current;
    const model = editor?.getModel();
    if (!model) return;
    const before = model.getValue();
    if (before === draft) return;
    const change = changedRange(before, draft);
    replaceInModel(model, change, change.text);
  }, [draft, path]);
  useEffect(() => {
    instance.current?.updateOptions({ ...editorOptions(noteEditorOptions(settings), zoom, path), contextmenu: false });
  }, [appSettings, settings, zoom, path]);
  return <div id={"wiki-text-" + paneId} ref={host} className="min-h-0 min-w-0 flex-1" />;
}

function Media({ paneId, path, mtime }: { paneId: string; path: string; mtime: number }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const player = useRef<HTMLVideoElement>(null);
  const media = mediaInfo(path);
  const name = fileName(path);
  const parent = path.slice(0, -name.length);
  useEffect(() => {
    if (isPdfPath(path)) return;
    let current = true;
    void readBinaryFile(parent, name).then(data => {
      if (current) setSrc("data:" + (media?.mime ?? data.mime) + ";base64," + data.base64);
    }).catch(e => { if (current) setError(String(e)); });
    return () => { current = false; };
  }, [parent, name, path, mtime, media]);
  if (isPdfPath(path)) return <PdfPreview id="wiki-pdf" project={parent} path={name} mtimeMs={mtime} onOpenExternal={() => void openChange(parent, name, "default")} />;
  if (error || !src) return <p id="wiki-media-status">{error || "Loading…"}</p>;
  const video = media?.kind === "video";
  const failed = () => setError("No preview available.");
  return (
    <div id={"wiki-media-" + paneId} className="relative flex min-h-0 flex-1">
      {video
        ? <video id={"wiki-video-" + paneId} ref={player} src={src} aria-label={name} controls className="size-full object-contain" onError={failed} />
        : <img id="wiki-image" src={src} alt={name} className="size-full object-contain" onError={failed} />}
      <MediaPreviewButton id={"wiki-media-preview-" + paneId} label={name} src={src} video={video}
        onOpen={() => player.current?.pause()} />
    </div>
  );
}

function EditorBody({ paneId, maxWidth, flipped, onFileDrop, children: [source, preview] }: {
  paneId: string;
  maxWidth: number | null;
  flipped: boolean;
  onFileDrop?: NoteDropHandler;
  children: [ReactNode, ReactNode];
}) {
  const body = useRef<HTMLDivElement>(null);
  const drop = useRef(onFileDrop);
  drop.current = onFileDrop;
  const acceptsFiles = !!onFileDrop;
  useLayoutEffect(() => {
    if (acceptsFiles && body.current) return bindNoteDrop(body.current, (...args) => drop.current?.(...args));
  }, [acceptsFiles]);
  const split = !!source && !!preview;
  const [ratio, setRatio] = useState(0.5);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = body.current;
    if (!split || !element) return;
    // The shared vertical splitter occupies one pixel between the columns.
    const measure = () => setWidth(Math.max(0, element.clientWidth - 1));
    measure();
    return observeResize(element, measure);
  }, [split]);
  const min = Math.round(width * 0.2);
  // Keep the source width and both DOM nodes intact when swapping sides.
  const leftRatio = flipped ? 1 - ratio : ratio;
  return (
    <div
      id={"wiki-editor-body-" + paneId}
      ref={body}
      data-note-drop={acceptsFiles ? "" : undefined}
      className={cn(
        "relative mx-auto min-h-0 w-full min-w-0 flex-1",
        split ? "grid grid-rows-1" : "flex",
        split && flipped && "[&>:first-child]:order-last [&>:last-child]:order-first [reading-flow:grid-rows]",
      )}
      style={{
        maxWidth: maxWidth ? `${maxWidth / 16}rem` : undefined,
        gridTemplateColumns: split ? `minmax(0, ${leftRatio}fr) auto minmax(0, ${1 - leftRatio}fr)` : undefined,
      }}
    >
      {source}
      {split && (
        <Splitter
          id={"wiki-split-resize-" + paneId}
          label="Resize source and reading panes"
          orientation="vertical"
          invert={flipped}
          size={Math.round(width * ratio)}
          min={min}
          max={width - min}
          onResize={size => { if (width) setRatio(size / width); }}
          onReset={() => setRatio(0.5)}
        />
      )}
      {preview}
    </div>
  );
}

export function NoteEditor({ paneId, doc, view, notes, heading, settings, root, onView, onChange, onReload, onSave, onClose, onOpenPath, onOpenFolder, onCreateNote, onError, onSplit, onFollowLink, onHoverNote, onHoverTag, onAttachFiles, onInsertTemplate, onRename, onDelete, onBack, onForward }: {
  paneId: string;
  doc: NoteDocument;
  view: NoteView;
  notes: VaultNote[];
  heading?: string;
  settings: VaultSettings;
  root?: string | null;
  onView: (view: NoteView) => void;
  onChange: (text: string) => void;
  onReload: () => void;
  onSave: () => void;
  onClose: () => void;
  onOpenPath: (path: string, heading?: string) => void;
  onOpenFolder?: (path: string) => void;
  onCreateNote: (name: string) => void;
  onError: (message: string) => void;
  onSplit: (direction: "right" | "down") => void;
  onFollowLink: () => void;
  onHoverNote?: (note: HoverNote | null, x: number, y: number, open?: boolean) => void;
  onHoverTag?: (tag: string | null, x: number, y: number, open?: boolean) => void;
  onAttachFiles?: (files: File[] | string[], dropOffset?: number) => void;
  onInsertTemplate?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onBack?: () => void;
  onForward?: () => void;
}) {
  const dirty = isNoteDirty(doc);
  const media = isPdfPath(doc.path) || !!mediaInfo(doc.path);
  const note = isVaultNote(doc.path);
  const maxWidth = settings[`${note ? view : "source"}MaxWidth`];
  const showSource = !note || view === "source" || view === "split";
  const showPreview = note && (view === "preview" || view === "split" || view === "live");
  function navTitle(label: string, command: string) {
    const key = wikiShortcutLabel(command, settings.shortcuts);
    return key ? label + " (" + key + ")" : label;
  }
  const sourceRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const split = showSource && showPreview && !doc.file.binary && !doc.file.tooLarge && !media;
  const [flipped, setFlipped] = useState(false);
  const flipSides = split ? () => setFlipped(current => !current) : undefined;
  useLayoutEffect(() => {
    if (split && sourceRef.current && previewRef.current) {
      return syncWikiScroll(sourceRef.current, previewRef.current);
    }
  }, [split, paneId, doc.path]);
  const [menu, setMenu] = useState<{ x: number; y: number; source: boolean } | null>(null);
  const relative = root ? relativeTo(root, doc.path) : null;
  const folders = relative?.split("/").slice(0, -1) ?? [];
  function runSource(action: string) {
    const editor = sourceRef.current;
    editor?.focus();
    editor?.trigger("ce-wiki", action, null);
  }
  const dropFiles: NoteDropHandler = (files, x, y, target) => {
    const preview = previewRef.current;
    const source = sourceRef.current;
    let offset = doc.draft.length;
    if (preview?.contains(target)) {
      offset = previewDropOffset(preview, doc.draft, target, y);
      preview.querySelector<HTMLElement>("[data-live-note]")?.focus({ preventScroll: true });
    } else if (source) {
      const position = source.getTargetAtClientPoint(x, y)?.position;
      if (position) offset = source.getModel()?.getOffsetAt(position) ?? offset;
    }
    source?.focus();
    onAttachFiles?.(files, offset);
  };
  return (
    <section
      id={"wiki-editor-" + paneId}
      className="@container/editor flex min-h-0 min-w-0 flex-1 flex-col"
      onContextMenu={event => {
        if (event.target instanceof Element && event.target.closest(".monaco-editor")) return;
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY, source: false });
      }}
      onPasteCapture={event => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (!media && files.length) {
          event.preventDefault();
          event.stopPropagation();
          onAttachFiles?.(files);
        }
      }}
    >
      <div id={"wiki-editor-actions-" + paneId} className="grid shrink-0 grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 px-3 py-1.5 @[34rem]/editor:grid-cols-[auto_minmax(0,1fr)_auto]">
        {(onBack || onForward) && (
          <div id={"wiki-nav-" + paneId} className="flex shrink-0 items-center gap-0.5">
            {onBack && <button id={"wiki-nav-back-" + paneId} type="button" title={navTitle("Back", "nav-back")} aria-label="Back" className={navButton} onClick={onBack}><ArrowLeft id={"wiki-nav-back-icon-" + paneId} size={14} aria-hidden="true" /></button>}
            {onForward && <button id={"wiki-nav-forward-" + paneId} type="button" title={navTitle("Forward", "nav-forward")} aria-label="Forward" className={navButton} onClick={onForward}><ArrowRight id={"wiki-nav-forward-icon-" + paneId} size={14} aria-hidden="true" /></button>}
          </div>
        )}
        <nav id={"wiki-breadcrumb-" + paneId} aria-label="Document path" title={relative || doc.path}
          className="col-span-full row-start-2 flex min-w-0 items-center justify-start text-zinc-300 @[34rem]/editor:col-start-2 @[34rem]/editor:col-end-3 @[34rem]/editor:row-start-1">
          {folders.map((folder, index) => {
            const path = folders.slice(0, index + 1).join("/");
            return (
              <span key={path} className="flex min-w-0 items-center">
                <button
                  id={"wiki-breadcrumb-folder-" + paneId + "-" + index}
                  type="button"
                  className="min-w-0 truncate rounded-sm enabled:cursor-pointer enabled:hover:underline focus-visible:ring-1 focus-visible:ring-sky-500"
                  title={"Open " + path + " in Files"}
                  aria-label={"Open " + path + " in Files"}
                  disabled={!onOpenFolder}
                  onClick={() => onOpenFolder?.(path)}
                >
                  {folder}
                </button>
                <span aria-hidden="true" className="shrink-0 whitespace-pre text-zinc-500"> / </span>
              </span>
            );
          })}
          <button
            id={"wiki-editor-name-" + paneId}
            aria-current="page"
            type="button"
            className="max-w-full shrink-0 truncate rounded-sm not-only:max-w-[60%] enabled:cursor-pointer enabled:hover:underline focus-visible:ring-1 focus-visible:ring-sky-500"
            title={onRename ? "Rename " + fileName(doc.path) : doc.path}
            aria-label={onRename ? "Rename " + fileName(doc.path) : undefined}
            disabled={!onRename}
            onClick={onRename}
          >
            {dirty ? "● " : ""}{noteTitle(doc.path)}
          </button>
        </nav>
        <div className="col-start-[-2] row-start-1 flex items-center justify-end gap-1">
          {doc.saving && <span id={"wiki-editor-saving-" + paneId} className="text-[11px] text-zinc-500">Saving</span>}
          {note && (
            <div id={"wiki-view-toggle-" + paneId} role="group" aria-label="Note view" className="flex h-7 shrink-0 items-center gap-0.5">
              {viewModes.map(({ value, label, icon: Icon }) => (
                <button
                  id={"wiki-view-" + value + "-" + paneId}
                  key={value}
                  type="button"
                  title={value === "split" && split ? "Flip sides" : label}
                  aria-label={value === "split" && split ? "Flip sides" : label}
                  aria-pressed={view === value}
                  className={cn(
                    "flex h-6 items-center rounded px-1.5 focus-visible:outline-1 focus-visible:outline-sky-400",
                    view === value ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200",
                  )}
                  onClick={value === "split" && flipSides ? flipSides : () => onView(value)}
                >
                  <Icon id={"wiki-view-" + value + "-icon-" + paneId} size={14} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          {note && (
            <NoteActions
              key={doc.path}
              paneId={paneId}
              path={doc.path}
              root={root}
              editable={!doc.file.binary && !doc.file.tooLarge}
              useTrash={settings.useTrash}
              onFlipSides={flipSides}
              onInsert={block => insertNoteBlock(paneId, doc.path, doc.draft, block, onChange)}
              onInsertTemplate={onInsertTemplate}
              onSave={onSave}
              onRename={onRename}
              onDelete={onDelete}
            />
          )}
        </div>
      </div>
      {doc.error && <p id={"wiki-editor-error-" + paneId} className="p-3 text-amber-300">{doc.error}</p>}
      {note && settings.showProperties && view !== "source" && (
        <NoteProperties id={"wiki-properties-" + paneId} collapsible frontmatter={parseFrontmatter(doc.draft).data} text={doc.draft} onChange={onChange} />
      )}
      {media ? <Media key={doc.path} paneId={paneId} path={doc.path} mtime={doc.file.mtimeMs} /> : doc.file.binary || doc.file.tooLarge ?
        <p id={"wiki-unsupported-" + paneId} className="p-4">This binary or oversized file cannot be edited as text.</p> :
        <EditorBody paneId={paneId} maxWidth={maxWidth} flipped={flipped}
          onFileDrop={note && root && onAttachFiles ? dropFiles : undefined}>
          {showSource && <TextEditor instance={sourceRef} notes={notes} paneId={paneId} path={doc.path} draft={doc.draft} settings={settings} onChange={onChange} onContextMenu={(x, y) => setMenu({ x, y, source: true })} />}
          {showPreview && (
            <NotePreview
              key={doc.path}
              id={"wiki-preview-" + paneId}
              root={previewRef}
              paneId={paneId}
              path={doc.path}
              text={doc.draft}
              notes={notes}
              fontSize={settings.fontSize}
              live={view === "live"}
              heading={heading}
              settings={settings}
              onChange={onChange}
              onOpenPath={onOpenPath}
              onCreateNote={onCreateNote}
              onError={onError}
              onHoverNote={onHoverNote}
              onHoverTag={onHoverTag}
              onInsertTemplate={onInsertTemplate}
            />
          )}
        </EditorBody>}
      {menu && (
        <ContextMenu id={"wiki-editor-menu-" + paneId} label="Note actions" x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          {menu.source && <>
            <ContextMenuItem id={"wiki-editor-menu-cut-" + paneId} icon={<Scissors />} label="Cut" onClick={() => { setMenu(null); runSource("editor.action.clipboardCutAction"); }} />
            <ContextMenuItem id={"wiki-editor-menu-copy-" + paneId} icon={<Copy />} label="Copy" onClick={() => { setMenu(null); runSource("editor.action.clipboardCopyAction"); }} />
            <ContextMenuItem id={"wiki-editor-menu-paste-" + paneId} icon={<ClipboardPaste />} label="Paste" onClick={() => { setMenu(null); runSource("editor.action.clipboardPasteAction"); }} />
            <ContextMenuItem id={"wiki-editor-menu-select-" + paneId} label="Select all" onClick={() => { setMenu(null); runSource("editor.action.selectAll"); }} />
            <ContextMenuItem id={"wiki-editor-menu-find-" + paneId} icon={<Search />} label="Find" onClick={() => { setMenu(null); runSource("actions.find"); }} />
          </>}
          {!menu.source && <>
            <ContextMenuItem id={"wiki-editor-menu-copy-" + paneId} icon={<Copy />} label="Copy" onClick={() => {
              const text = window.getSelection()?.toString() || doc.draft;
              setMenu(null);
              void navigator.clipboard.writeText(text).catch(error => onError(String(error)));
            }} />
            <ContextMenuItem id={"wiki-editor-menu-select-" + paneId} label="Select all" onClick={() => {
              setMenu(null);
              const preview = previewRef.current;
              const selection = window.getSelection();
              if (!preview || !selection) return;
              const range = document.createRange();
              range.selectNodeContents(preview);
              selection.removeAllRanges();
              selection.addRange(range);
            }} />
          </>}
          {note && <ContextMenuItem id={"wiki-editor-menu-follow-" + paneId} label="Follow wiki link" onClick={() => { setMenu(null); onFollowLink(); }} />}
          <ContextMenuSeparator id={"wiki-editor-menu-separator-view-" + paneId} />
          {note && <>
            <ContextMenuItem id={"wiki-editor-menu-source-" + paneId} icon={<FileCode2 />} label="Source" onClick={() => { setMenu(null); onView("source"); }} />
            <ContextMenuItem id={"wiki-editor-menu-live-" + paneId} icon={<FilePenLine />} label="Live Preview" onClick={() => { setMenu(null); onView("live"); }} />
            <ContextMenuItem id={"wiki-editor-menu-reading-" + paneId} icon={<Eye />} label="Reading" onClick={() => { setMenu(null); onView("preview"); }} />
            <ContextMenuItem id={"wiki-editor-menu-split-view-" + paneId} icon={<Columns2 />} label="Split source and reading" onClick={() => { setMenu(null); onView("split"); }} />
          </>}
          <ContextMenuSeparator id={"wiki-editor-menu-separator-pane-" + paneId} />
          <ContextMenuItem id={"wiki-editor-menu-split-right-" + paneId} icon={<Columns2 />} label="Split right" onClick={() => { setMenu(null); onSplit("right"); }} />
          <ContextMenuItem id={"wiki-editor-menu-split-down-" + paneId} label="Split down" onClick={() => { setMenu(null); onSplit("down"); }} />
          <ContextMenuItem id={"wiki-editor-menu-save-" + paneId} icon={<Save />} label="Save" onClick={() => { setMenu(null); onSave(); }} />
          <ContextMenuItem id={"wiki-editor-menu-reload-" + paneId} label="Reload" onClick={() => { setMenu(null); onReload(); }} />
          <ContextMenuSeparator id={"wiki-editor-menu-separator-path-" + paneId} />
          <ContextMenuItem id={"wiki-editor-menu-copy-path-" + paneId} icon={<Copy />} label="Copy path" onClick={() => {
            setMenu(null);
            void navigator.clipboard.writeText(doc.path).catch(error => onError(String(error)));
          }} />
          {relative && <ContextMenuItem id={"wiki-editor-menu-copy-relative-" + paneId} icon={<Copy />} label="Copy relative path" onClick={() => {
            setMenu(null);
            void navigator.clipboard.writeText(relative).catch(error => onError(String(error)));
          }} />}
          <ContextMenuItem id={"wiki-editor-menu-close-" + paneId} icon={<X />} label="Close" onClick={() => { setMenu(null); onClose(); }} />
        </ContextMenu>
      )}
    </section>
  );
}

export async function loadNoteDocument(path: string): Promise<NoteDocument> {
  const result = await standaloneDocument(path);
  return { ...result, draft: result.file.text };
}

export async function saveNoteDocument(doc: NoteDocument): Promise<NoteDocument> {
  const saved = await standaloneDocument(doc.path, { previous: doc.file.text, mtimeMs: doc.file.mtimeMs, text: doc.draft });
  return { ...saved, draft: doc.draft === doc.file.text ? saved.file.text : doc.draft, error: undefined, saving: false };
}

export async function confirmWikiClose(doc: NoteDocument) {
  if (doc.saving) return false;
  return !isNoteDirty(doc) || confirm("Discard edits to " + fileName(doc.path) + "?");
}

type WikiTabStyle = Pick<VaultSettings, "tabFontSize" | "tabHeight" | "tabMaxWidth">;

export function WorkspaceTabs({ settings, paneId, paths, docs, active, root, closeSelection, onSelect, onNewNote, onRename, onClose, onCloseMany, onSplit }: {
  closeSelection: React.Ref<() => void>;
  settings: WikiTabStyle;
  paths: string[];
  paneId: string;
  docs: NoteDocument[];
  active: string;
  root?: string | null;
  onSelect: (path: string) => void;
  onNewNote?: () => void;
  onRename: (path: string) => void;
  onClose: (path: string) => void;
  onCloseMany: (paths: string[]) => void;
  onSplit: (paneId: string, direction: "right" | "down") => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef(active);
  const [menu, setMenu] = useState<{ path: string; x: number; y: number } | null>(null);
  const dropIndex = useWikiStripDrop(paneId);
  const selectedSet = new Set(selected);
  const selectedPaths = paths.filter(path => selectedSet.has(path));

  function closeTargets(targets: string[]) {
    setMenu(null);
    if (targets.length > 1) onCloseMany(targets);
    else if (targets.length === 1) onClose(targets[0]);
  }

  useImperativeHandle(closeSelection, () => () => {
    closeTargets(selectedPaths.length ? selectedPaths : active ? [active] : []);
  });

  useEffect(() => {
    setSelected(current => current.filter(path => paths.includes(path)));
  }, [paths.join("\0")]);

  // Navigation outside the strip starts a new selection at the newly active tab.
  useEffect(() => {
    setSelected(current => current.length ? [] : current);
  }, [active]);

  useEffect(() => {
    if (!selected.length) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected([]);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected.length]);

  function choose(path: string, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, start = active) {
    if (event.shiftKey) {
      // Keep a fixed end while extending or shrinking a live range. After a close
      // or Escape, the old anchor may be gone or belong to a previous selection.
      if (!selectedPaths.length || !paths.includes(anchor.current)) anchor.current = start || path;
      const from = paths.indexOf(anchor.current);
      const to = paths.indexOf(path);
      if (from >= 0 && to >= 0) {
        setSelected(paths.slice(Math.min(from, to), Math.max(from, to) + 1));
        return;
      }
    }
    if (event.ctrlKey || event.metaKey) {
      anchor.current = path;
      setSelected(current => {
        const base = current.length ? current : active ? [active] : [];
        const next = base.includes(path) ? base.filter(item => item !== path) : [...base, path];
        return next.length <= 1 && next[0] === active ? [] : next;
      });
      return;
    }
    anchor.current = path;
    setSelected([]);
    onSelect(path);
  }

  const menuIndex = menu ? paths.indexOf(menu.path) : -1;
  const menuTargets = menu && selectedSet.has(menu.path) ? selectedPaths : menu ? [menu.path] : [];
  return (
    <div id={"wiki-tabs-" + paneId} data-wiki-strip={paneId} role="tablist" aria-multiselectable="true"
      ref={bindWikiTabScroll}
      style={{ height: `${settings.tabHeight / 16}rem` }}
      className="wiki-tabs-scroll flex shrink-0 items-stretch gap-1 overflow-x-auto overflow-y-hidden bg-zinc-800 px-3 pt-1.5">
      {paths.map((path, index) => (
        <WikiTab
          key={path}
          tabStyle={settings}
          paneId={paneId}
          index={index}
          path={path}
          doc={docs.find(item => item.path === path)}
          active={active === path}
          selected={selectedPaths.length ? selectedSet.has(path) : undefined}
          dropBefore={dropIndex === index}
          dropAfter={dropIndex === index + 1 && index === paths.length - 1}
          onChoose={choose}
          onClose={onClose}
          onOpenMenu={(path, x, y) => {
            setSelected(current => current.includes(path) ? current : []);
            setMenu({ path, x, y });
          }}
        />
      ))}
      {onNewNote && (
        <button id={"wiki-tab-new-" + paneId} type="button" className={cn(navButton, "self-center hover:bg-zinc-700")}
          title="New note" aria-label="New note" onClick={onNewNote}>
          <Plus size={16} aria-hidden="true" />
        </button>
      )}
      {menu && menuIndex >= 0 && (
        <ContextMenu id={"wiki-tab-menu-" + paneId} label="Tab actions" x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <ContextMenuItem id={"wiki-tab-menu-close-" + paneId} icon={<X />} label={menuTargets.length > 1 ? "Close selected" : "Close"} onClick={() => closeTargets(menuTargets)} />
          <ContextMenuItem id={"wiki-tab-menu-close-others-" + paneId} label="Close others" disabled={paths.length < 2} onClick={() => {
            setMenu(null);
            onCloseMany(paths.filter(path => path !== menu.path));
          }} />
          <ContextMenuItem id={"wiki-tab-menu-close-left-" + paneId} label="Close to the left" disabled={menuIndex <= 0} onClick={() => {
            setMenu(null);
            onCloseMany(paths.slice(0, menuIndex));
          }} />
          <ContextMenuItem id={"wiki-tab-menu-close-right-" + paneId} label="Close to the right" disabled={menuIndex < 0 || menuIndex >= paths.length - 1} onClick={() => {
            setMenu(null);
            onCloseMany(paths.slice(menuIndex + 1));
          }} />
          <ContextMenuItem id={"wiki-tab-menu-close-all-" + paneId} label="Close all" onClick={() => {
            setMenu(null);
            onCloseMany(paths);
          }} />
          {menu.path !== GRAPH_TAB && <>
            <ContextMenuSeparator id={"wiki-tab-menu-separator-" + paneId} />
            <ContextMenuItem id={"wiki-tab-menu-split-right-" + paneId} icon={<Columns2 />} label="Split right" onClick={() => {
              setMenu(null);
              onSelect(menu.path);
              onSplit(paneId, "right");
            }} />
            <ContextMenuItem id={"wiki-tab-menu-split-down-" + paneId} label="Split down" onClick={() => {
              setMenu(null);
              onSelect(menu.path);
              onSplit(paneId, "down");
            }} />
            <ContextMenuSeparator id={"wiki-tab-menu-separator-path-" + paneId} />
            {root && relativeTo(root, menu.path) && (
              <ContextMenuItem id={"wiki-tab-menu-rename-" + paneId} icon={<Pencil />} label="Rename…" onClick={() => {
                setMenu(null);
                onRename(menu.path);
              }} />
            )}
            <ContextMenuItem id={"wiki-tab-menu-copy-path-" + paneId} icon={<Copy />} label="Copy path" onClick={() => {
              setMenu(null);
              void navigator.clipboard.writeText(menu.path);
            }} />
            {root && relativeTo(root, menu.path) && (
              <ContextMenuItem id={"wiki-tab-menu-copy-relative-" + paneId} icon={<Copy />} label="Copy relative path" onClick={() => {
                setMenu(null);
                void navigator.clipboard.writeText(relativeTo(root, menu.path) ?? menu.path);
              }} />
            )}
          </>}
        </ContextMenu>
      )}
    </div>
  );
}

function WikiTab({ tabStyle, paneId, index, path, doc, active, selected, dropBefore, dropAfter, onChoose, onClose, onOpenMenu }: {
  tabStyle: WikiTabStyle;
  paneId: string;
  index: number;
  path: string;
  doc?: NoteDocument;
  active: boolean;
  selected?: boolean;
  dropBefore: boolean;
  dropAfter: boolean;
  onChoose: (path: string, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, start?: string) => void;
  onClose: (path: string) => void;
  onOpenMenu: (path: string, x: number, y: number) => void;
}) {
  const graph = path === GRAPH_TAB;
  const title = graph ? "Graph" : noteTitle(path);
  const tab = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (active) tab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabStyle.tabFontSize, tabStyle.tabMaxWidth]);
  const dragging = useWikiTabDragging(paneId, path);
  return (
    <div
      id={`wiki-tab-${paneId}-${index}`}
      ref={tab}
      role="tab"
      data-wiki-tab={path}
      title={graph ? title : path}
      aria-label={graph ? title : path}
      aria-current={active || undefined}
      aria-selected={selected ?? active}
      tabIndex={0}
      style={{
        fontSize: `${tabStyle.tabFontSize / 16}rem`,
        maxWidth: `${tabStyle.tabMaxWidth / 16}rem`,
      }}
      className={cn(
        "relative flex shrink-0 cursor-pointer items-center gap-3 rounded-t-lg pr-1.5 pl-3 leading-tight select-none outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-500",
        active ? "wiki-tab-current z-10 bg-zinc-950 text-zinc-100" : "text-zinc-300 hover:bg-zinc-900/60",
        selected && "bg-sky-500/25 text-zinc-100 ring-1 ring-inset ring-sky-400/75 hover:bg-sky-500/30",
        dropBefore && "editor-tab-drop-before",
        dropAfter && "editor-tab-drop-after",
        dragging && "opacity-40",
      )}
      onPointerDown={event => {
        if (event.button !== 0) return;
        if (event.target instanceof Element && event.target.closest("[data-wiki-tab-close]")) return;
        const multi = event.ctrlKey || event.metaKey || event.shiftKey;
        onChoose(path, event);
        if (!multi) startWikiTabGesture(event, path, paneId, title);
      }}
      onMouseDown={event => {
        if (event.button === 1) {
          event.preventDefault();
          onClose(path);
        }
      }}
      onContextMenu={event => {
        event.preventDefault();
        onOpenMenu(path, event.clientX, event.clientY);
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return;
        if (event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey &&
            (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          event.preventDefault();
          const next = event.key === "ArrowLeft" ? event.currentTarget.previousElementSibling : event.currentTarget.nextElementSibling;
          if (next instanceof HTMLElement && next.dataset.wikiTab) {
            onChoose(next.dataset.wikiTab, event, path);
            next.focus();
          }
        } else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onChoose(path, event);
        }
      }}
    >
      {graph && <Network id={"wiki-tab-graph-icon-" + paneId} size={13} className="shrink-0" aria-hidden="true" />}
      <span className="min-w-0">
        <span id={`wiki-tab-label-${paneId}-${index}`} className="wiki-tab-label block truncate">
          {doc && isNoteDirty(doc) ? "● " : ""}{title}
        </span>
      </span>
      <button
        id={`wiki-tab-close-${paneId}-${index}`}
        data-wiki-tab-close=""
        type="button"
        title={"Close " + title}
        aria-label={"Close " + title}
        className="flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 hover:bg-zinc-700/70 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-400"
        onClick={event => { event.stopPropagation(); onClose(path); }}
      >
        <X id={`wiki-tab-close-icon-${paneId}-${index}`} size={14} />
      </button>
    </div>
  );
}
