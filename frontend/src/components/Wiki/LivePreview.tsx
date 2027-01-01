import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { mapPreviewPoint, mapPreviewRange, previewBlocks } from "@/lib/markdown-preview-selection";
import { extendSelection, selectionWindow } from "@/lib/markdown-selection";
import { liveSpan, type LiveSpan } from "@/lib/markdown-live";
import type { VaultNote } from "@/lib/wiki-index";
import { noteSelectionChanged, registerNoteEditor, type NoteEditorHandle } from "@/lib/wiki-editors";
import { SLASH_COMMANDS } from "@/lib/wiki-templates";
import { toggleTaskLine } from "@/lib/wiki-links";
import { useWikiPicker } from "./WikiPicker";
import { NoteMarkdown } from "./NoteMarkdown";
import { MarkdownFolds } from "../Editor/MarkdownSection";

type Props = {
  id: string;
  paneId: string;
  path: string;
  text: string;
  notes: VaultNote[];
  showFrontmatter: boolean;
  showUnresolvedLinks: boolean;
  folded?: ReadonlySet<number>;
  onToggleFold: (line: number) => void;
  hoverPreview?: boolean;
  onChange: (text: string) => void;
  onOpenUrl: (href: string) => void;
  onOpenPath: (path: string, heading?: string) => void;
  onCreateNote: (name: string) => void;
  onHoverNote?: (note: VaultNote | null, x: number, y: number, open?: boolean) => void;
  onHoverTag?: (tag: string | null, x: number, y: number, open?: boolean) => void;
  onInsertTemplate?: () => void;
};

type Block = LiveSpan & { caret: number; selectionEnd?: number; backward?: boolean };

function lineOf(element: HTMLElement) {
  return Number(element.dataset.mdStart) + Number(element.closest<HTMLElement>("[data-offset]")?.dataset.offset ?? 0);
}

function lineStart(source: string, line: number) {
  let index = 0;
  for (let current = 1; current < line; current += 1) {
    const next = source.indexOf("\n", index);
    if (next < 0) return source.length;
    index = next + 1;
  }
  return index;
}

function lineEnd(source: string, line: number) {
  const start = lineStart(source, line);
  const next = source.indexOf("\n", start);
  return next < 0 ? source.length : next;
}

export function LivePreview({ id, paneId, path, text, notes, showFrontmatter, showUnresolvedLinks, folded, onToggleFold, hoverPreview = true, onChange, onOpenUrl, onOpenPath, onCreateNote, onHoverNote, onHoverTag, onInsertTemplate }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const suppressClick = useRef(false);
  const revealNeighbor = useRef(false);
  const draggingField = useRef(false);
  const fromPreview = useRef(false);
  const finishSelection = useRef<(event: MouseEvent) => void>(() => {});
  const [block, setBlock] = useState<Block | null>(null);
  const [slash, setSlash] = useState(false);
  const history = useRef<string[]>([]);
  const future = useRef<string[]>([]);
  const active = block;
  const split = active && !active.inline;
  const before = active ? text.slice(0, active.start) : text;
  const after = active ? text.slice(active.end) : "";
  const value = active ? text.slice(active.start, active.end) : "";
  const picker = useWikiPicker(id, input, value, (next, caret) => change(next, false, undefined, caret));
  const startLine = active ? before.split("\n").length : 1;
  const endLine = startLine + value.split("\n").length - 1;

  const toggle = useCallback((line: number) => {
    setBlock(null);
    onToggleFold(line);
  }, [onToggleFold]);

  const prefixFolds = useMemo(() => folded ? { id, folded, toggle, offset: 0, continues: Boolean(split) } : null, [id, folded, toggle, split]);
  const suffixFolds = useMemo(() => folded ? { id, folded, toggle, offset: endLine - 1, continues: false } : null, [id, folded, toggle, endLine]);

  useLayoutEffect(() => {
    const field = input.current;
    if (!active) return;
    if (!field) {
      // An edit can turn the line into a different block (e.g. a divider),
      // or remove it altogether. Keep the caret in a source editor then.
      if (active.inline) setBlock(selectionWindow(text, active.start + active.caret, active.start + active.caret));
      return;
    }
    field.focus({ preventScroll: true });
    field.setSelectionRange(active.caret, active.selectionEnd ?? active.caret, active.backward ? "backward" : "forward");
    if (revealNeighbor.current) {
      revealNeighbor.current = false;
      field.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [active, text]);

  useEffect(noteSelectionChanged, [active]);

  function extent(node: HTMLElement | undefined): LiveSpan {
    if (!node) return { start: text.lastIndexOf("\n") + 1, end: text.length };
    const first = lineOf(node);
    const last = first + Number(node.dataset.mdEnd) - Number(node.dataset.mdStart);
    const start = lineStart(text, first);
    const end = lineEnd(text, last);
    return node.hasAttribute("data-md-inline")
      ? liveSpan(text, start, end, node.tagName, node.hasAttribute("data-md-link"))
      : { start, end };
  }

  function select(anchor: number, focus: number, span?: LiveSpan) {
    if (span?.inline && Math.min(anchor, focus) >= span.start && Math.max(anchor, focus) <= span.end) {
      setBlock({ ...span, caret: Math.min(anchor, focus) - span.start, selectionEnd: Math.max(anchor, focus) - span.start, backward: anchor > focus });
    } else setBlock(selectionWindow(text, anchor, focus, span));
  }

  function edit(node: HTMLElement | undefined, atEnd = false) {
    const span = extent(node);
    const pos = atEnd ? span.end : span.start;
    select(pos, pos, span);
  }

  function pointInSource(node: Node, offset: number, edge?: "start" | "end") {
    return root.current ? mapPreviewPoint(root.current, text, node, offset, extent, split ? active.end : 0, edge) : null;
  }

  finishSelection.current = event => {
    if (event.button !== 0) return;
    if (!fromPreview.current && event.target instanceof Element && event.target.closest("[data-wiki-image]")) return;
    const pane = root.current;
    if (!pane || (!fromPreview.current && !(event.target instanceof Node && pane.contains(event.target)))) return;
    fromPreview.current = false;
    const field = input.current;
    const selection = window.getSelection();
    if (active && field && draggingField.current) {
      draggingField.current = false;
      const rect = field.getBoundingClientRect();
      if (event.clientY >= rect.top && event.clientY <= rect.bottom) return;
      const hit = document.caretRangeFromPoint(event.clientX, event.clientY);
      const end = hit && pointInSource(hit.startContainer, hit.startOffset, event.clientY < rect.top ? "start" : "end");
      if (!end || end.span.start === active.start) return;
      const anchor = active.start + (field.selectionDirection === "backward" ? field.selectionEnd : field.selectionStart);
      select(anchor, end.pos, { start: Math.min(active.start, end.span.start), end: Math.max(active.end, end.span.end) });
    } else {
      if (!selection?.rangeCount || selection.isCollapsed) return;
      if (!pane.contains(selection.anchorNode) && !pane.contains(selection.focusNode)) return;
      const range = selection.getRangeAt(0);
      const mapped = mapPreviewRange(pane, text, range, extent, split ? active.end : 0);
      if (!mapped) return;
      const backward = selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;
      selection.removeAllRanges();
      const span = mapped.left.span.start === mapped.right.span.start ? mapped.left.span : { start: mapped.left.span.start, end: mapped.right.span.end };
      select(backward ? mapped.right.pos : mapped.left.pos, backward ? mapped.left.pos : mapped.right.pos, span);
    }
    suppressClick.current = true;
  };

  useEffect(() => {
    const onUp = (event: MouseEvent) => finishSelection.current(event);
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, []);

  function commit(next: string) {
    history.current.push(text);
    future.current = [];
    onChange(next);
  }

  const surface = useRef<Omit<NoteEditorHandle, "path">>(null!);
  surface.current = {
    focused: () => Boolean(input.current && document.activeElement === input.current),
    selection: () => {
      const field = input.current;
      if (!active || !field || field.selectionStart === field.selectionEnd) return null;
      return { start: active.start + field.selectionStart, end: active.start + field.selectionEnd };
    },
    caret: () => active && input.current ? active.start + input.current.selectionEnd : null,
    replaceRange: (range, next) => {
      if (document.activeElement === input.current) root.current?.focus({ preventScroll: true });
      setSlash(false);
      setBlock(null);
      commit(text.slice(0, range.start) + next + text.slice(range.end));
    },
  };
  useEffect(() => registerNoteEditor(paneId, {
    path,
    focused: () => surface.current.focused(),
    selection: () => surface.current.selection(),
    caret: () => surface.current.caret(),
    replaceRange: (range, next) => surface.current.replaceRange(range, next),
  }), [paneId, path]);

  function change(nextValue: string, advance = false, join?: "before" | "after", position = -1) {
    if (!active) return;
    const start = active.start - (join === "before" ? 1 : 0);
    const stop = active.end + (join === "after" ? 1 : 0);
    const next = text.slice(0, start) + nextValue + text.slice(stop);
    commit(next);
    const end = start + nextValue.length;
    const caret = join === "before" ? start : join === "after" || position < 0 ? end : start + position;
    if (advance) setBlock({ start: end, caret: 0, end });
    else if (active.inline && !join && !nextValue.includes("\n")) setBlock({ start, end, inline: true, link: active.link, caret: caret - start });
    else setBlock(selectionWindow(next, caret, caret, { start, end }));
  }

  const editor = active ? (
    <>
      <textarea
        id={id + "-edit"}
        ref={input}
        {...picker.attributes}
        aria-label={active.link ? "Edit link text" : "Edit Markdown block"}
        title={active.link ? "Press F2 to edit link Markdown" : undefined}
        data-md-start={split ? startLine : undefined}
        data-md-end={split ? endLine : undefined}
        rows={1}
        className={cn(
          "w-full resize-none border-0 bg-transparent p-0 outline-none [field-sizing:content]",
          active.inline ? "inline-block align-top" : "block",
          split && before.trim() && (/\n[ \t]*\n$/.test(before) ? "mt-[1lh]" : "mt-2"),
          split && after.trim() && (/^\n[ \t]*\n/.test(after) ? "mb-[1lh]" : "mb-2"),
        )}
        value={value}
        onSelect={noteSelectionChanged}
        onChange={event => {
          const next = event.currentTarget.value;
          setSlash(!active.link && /^\/[^\n]*$/.test(next.trim()));
          change(next, false, undefined, event.currentTarget.selectionStart);
          picker.update(event.currentTarget, active.link === "wiki");
        }}
        onKeyDown={event => {
          const field = event.currentTarget;
          if (event.nativeEvent.isComposing || picker.keyDown(event)) return;
          const atStart = field.selectionStart === 0 && field.selectionEnd === 0;
          const atEnd = field.selectionStart === value.length;
          const crossesEdge = (atStart && (event.key === "ArrowLeft" || event.key === "Backspace")) ||
            (atEnd && (event.key === "ArrowRight" || event.key === "Delete"));
          if (active.link && (event.key === "F2" || (!event.shiftKey && crossesEdge))) {
            event.preventDefault();
            picker.dismiss();
            const row = field.closest<HTMLElement>("[data-md-start]")!;
            const span = liveSpan(text, lineStart(text, startLine), lineEnd(text, startLine), row.tagName, false);
            const offset = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
            const pos = active.start + field.selectionStart + offset;
            select(pos, pos, span);
            return;
          }
          if (slash && event.key === "Escape") {
            event.preventDefault();
            setSlash(false);
            return;
          }
          if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
            event.preventDefault();
            setBlock(null);
            root.current?.focus({ preventScroll: true });
          } else if (event.shiftKey) {
            const backward = field.selectionDirection === "backward";
            const anchor = active.start + (backward ? field.selectionEnd : field.selectionStart);
            const focus = active.start + (backward ? field.selectionStart : field.selectionEnd);
            const span = active.inline && (event.key === "ArrowUp" || event.key === "ArrowDown")
              ? { start: lineStart(text, startLine), end: lineEnd(text, endLine) } : active;
            const next = extendSelection(text, span, focus, event.key, event.ctrlKey || event.metaKey);
            if (next !== null) {
              event.preventDefault();
              select(anchor, next, active);
            }
          } else if (field.selectionStart === field.selectionEnd && root.current) {
            if (active.link && event.key === "Enter" && atEnd) {
              event.preventDefault();
              const end = lineEnd(text, startLine);
              commit(text.slice(0, end) + "\n" + text.slice(end));
              setBlock({ start: end + 1, end: end + 1, caret: 0 });
              return;
            }
            if (event.key === "Backspace" && field.selectionStart === 0 && active.start > 0) {
              event.preventDefault();
              change(value, false, "before");
              return;
            }
            if (event.key === "Delete" && atEnd && active.end < text.length) {
              event.preventDefault();
              change(value, false, "after");
              return;
            }
            if (event.key === "Enter" && atEnd && value.endsWith("\n") && !/^\s*(```|~~~)/.test(value)) {
              event.preventDefault();
              change(value + "\n", true);
              return;
            }
            const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
            const singleRow = vertical && active.inline && field.clientHeight <= Math.ceil(parseFloat(getComputedStyle(field).lineHeight));
            const prev = (event.key === "ArrowUp" || event.key === "ArrowLeft") && (singleRow || field.selectionStart === 0);
            const next = (event.key === "ArrowDown" || event.key === "ArrowRight") && (singleRow || atEnd);
            if (!prev && !next) return;
            if (event.key === "ArrowLeft" && active.inline && before && !before.endsWith("\n")) {
              event.preventDefault();
              select(active.start - 1, active.start - 1);
              return;
            }
            const items = previewBlocks(root.current);
            const current = field.closest<HTMLElement>("[data-md-start]")!;
            const neighbor = items[items.indexOf(current) + (prev ? -1 : 1)];
            if (neighbor) {
              event.preventDefault();
              revealNeighbor.current = true;
              if (singleRow) {
                const span = extent(neighbor);
                const pos = Math.min(span.end, span.start + field.selectionStart);
                select(pos, pos, span);
              } else edit(neighbor, prev);
            }
          }
        }}
      />
      {slash && (
        <span className="relative block">
          <span id={id + "-slash"} className="absolute top-0 left-0 z-10 max-h-72 overflow-y-auto rounded border border-zinc-700 bg-zinc-900 py-1">
            {SLASH_COMMANDS.filter(command => command.label.toLowerCase().includes(value.replace(/^\//, "").toLowerCase()) || command.id.includes(value.replace(/^\//, "").toLowerCase())).map(command => (
              <button
                id={id + "-slash-" + command.id}
                key={command.id}
                type="button"
                className="block w-full px-3 py-1 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                onClick={() => {
                  setSlash(false);
                  if (command.id === "template") {
                    change("");
                    onInsertTemplate?.();
                  } else change(command.insert);
                }}
              >
                {command.label}
              </button>
            ))}
          </span>
        </span>
      )}
    </>
  ) : null;

  const render = (source: string, key: string, documentStart: boolean) => (
    <NoteMarkdown
      id={key}
      path={path}
      text={source}
      draft={text}
      live={active?.inline ? { line: startLine, editor } : {}}
      notes={notes}
      showFrontmatter={showFrontmatter}
      showUnresolvedLinks={showUnresolvedLinks}
      documentStart={documentStart}
      finishEdit={split && documentStart ? () => setBlock(null) : undefined}
      hoverPreview={hoverPreview}
      onOpenUrl={onOpenUrl}
      onOpenPath={onOpenPath}
      onCreateNote={onCreateNote}
      onToggleTask={line => onChange(toggleTaskLine(text, line))}
      onEditImage={(start, end, replacement) => {
        const offset = documentStart ? 0 : active?.end ?? 0;
        if (!replacement) root.current?.focus({ preventScroll: true });
        surface.current.replaceRange({ start: offset + start, end: offset + end }, replacement);
      }}
      onHoverNote={onHoverNote}
      onHoverTag={onHoverTag}
    />
  );

  return (
    <div
      id={id}
      ref={root}
      data-live-note=""
      tabIndex={0}
      className="min-h-full px-6 py-4 select-text outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-500 [&_[data-md-start]]:cursor-text"
      onMouseDownCapture={event => {
        suppressClick.current = false;
        fromPreview.current = !(event.target instanceof Element && event.target.closest("[data-wiki-image]"));
        draggingField.current = event.target === input.current;
      }}
      onClickCapture={event => {
        if (suppressClick.current && event.detail > 0) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onClick={event => {
        const target = event.target as HTMLElement;
        if (target.closest("a,textarea,input,summary,button,nav") || window.getSelection()?.type === "Range") return;
        const node = target.closest<HTMLElement>("[data-md-start]");
        if (!node) {
          if (active) setBlock(null);
          else edit(previewBlocks(event.currentTarget).pop(), true);
          return;
        }
        const point = document.caretRangeFromPoint(event.clientX, event.clientY);
        const hit = point && pointInSource(point.startContainer, point.startOffset);
        if (!hit) return edit(node);
        // WebView2 can return offset zero for whitespace after a parent list
        // label when a nested list follows the text node.
        if (hit.pos === hit.span.start && node.tagName === "LI" && point.startContainer.nodeType === Node.TEXT_NODE) {
          const label = document.createRange();
          label.selectNodeContents(point.startContainer);
          if (event.clientX > label.getBoundingClientRect().right) hit.pos = hit.span.end;
        }
        if (event.shiftKey && active && input.current) {
          const field = input.current;
          const anchor = active.start + (field.selectionDirection === "backward" ? field.selectionEnd : field.selectionStart);
          select(anchor, hit.pos, { start: Math.min(active.start, hit.span.start), end: Math.max(active.end, hit.span.end) });
        } else select(hit.pos, hit.pos, hit.span);
      }}
      onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
          event.preventDefault();
          select(0, text.length);
        } else if ((event.ctrlKey || event.metaKey) && /^(z|y)$/i.test(event.key)) {
          event.preventDefault();
          const redo = event.shiftKey || event.key.toLowerCase() === "y";
          const stack = redo ? future.current : history.current;
          const next = stack.pop();
          if (next === undefined) return;
          (redo ? history.current : future.current).push(text);
          setBlock(null);
          onChange(next);
        }
      }}
    >
      <div id={id + "-body"} className="text-zinc-200">
        <MarkdownFolds.Provider value={prefixFolds}>
          {render(split ? before : text, id + "-before", true)}
        </MarkdownFolds.Provider>
        {split && editor}
        {active && picker.popup}
        <div id={id + "-tail"} data-offset={endLine - 1}>
          <MarkdownFolds.Provider value={suffixFolds}>
            {split && after ? render(after, id + "-after", false) : null}
          </MarkdownFolds.Provider>
        </div>
      </div>
    </div>
  );
}
