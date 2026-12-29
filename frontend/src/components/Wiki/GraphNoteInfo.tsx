import { useRef, useState } from "react";
import { ArrowUpRight, GripVertical, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { graphInfoPositions, snapGraphInfo } from "@/lib/wiki-graph-layout";
import type { VaultNote } from "@/lib/wiki-index";

const positionKey = "ce-wiki.graph-info-corner";
type Position = typeof graphInfoPositions[number];

function readPosition(): Position {
  try {
    const saved = localStorage.getItem(positionKey);
    return graphInfoPositions.find(position => position === saved) ?? "Top right";
  } catch { /* Storage can be disabled. */ }
  return "Top right";
}

function movePosition(position: Position, key: string) {
  const index = graphInfoPositions.indexOf(position);
  const column = index % 3;
  switch (key) {
    case "ArrowLeft": return graphInfoPositions[column === 0 ? index : index - 1];
    case "ArrowRight": return graphInfoPositions[column === 2 ? index : index + 1];
    case "ArrowUp": return graphInfoPositions[column];
    case "ArrowDown": return graphInfoPositions[column + 3];
  }
}

export function GraphNoteInfo({ note, first, second, expanded, keyboard, onExpand, onOpen, onClose }: {
  note: VaultNote;
  first: ReadonlySet<string>;
  second: ReadonlySet<string>;
  expanded: boolean;
  keyboard: boolean;
  onExpand: (show: boolean) => void;
  onOpen: (path: string) => void;
  onClose: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; box: DOMRect; stage: DOMRect } | null>(null);
  const [preview, setPreview] = useState<{ x: number; y: number; target: Position } | null>(null);
  const [position, setPosition] = useState(readPosition);
  const top = position.startsWith("Top");
  const center = position.endsWith("center");
  const left = position.endsWith("left");
  const incoming = note.inlinks.filter(id => first.has(id)).length;
  const outgoing = note.resolved.filter(id => first.has(id)).length;

  function move(next: Position) {
    setPosition(next);
    try { localStorage.setItem(positionKey, next); } catch { /* Retain the position in memory. */ }
  }

  function cancelDrag() {
    drag.current = null;
    setPreview(null);
  }

  return (
    <aside id="wiki-graph-info" ref={card} aria-labelledby="wiki-graph-info-title" data-position={position} data-side={!center || undefined}
      style={preview ? { transform: `translate(${preview.x}px, ${preview.y}px)` } : undefined}
      className={cn("m-2 w-[250px] max-w-[calc(100%-1rem)] shrink-0 rounded-lg border border-zinc-700 bg-zinc-900 p-[12px] text-[12px] text-zinc-300 shadow-lg",
        top ? "order-first" : "order-last",
        center ? "self-center" : left ? "self-start @min-[560px]:order-first" : "self-end @min-[560px]:order-last",
        !center && (top ? "@min-[560px]:self-start" : "@min-[560px]:self-end"),
        preview && "z-30 select-none border-sky-400 shadow-xl")}>
      <div className="flex items-center gap-2">
        <button id="wiki-graph-info-handle" type="button" aria-label={"Move note info, " + position}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
          title="Drag to reposition or use the arrow keys"
          className="-ml-1 grid size-[24px] shrink-0 cursor-grab touch-none place-items-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-400 active:cursor-grabbing"
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0 || !card.current?.parentElement) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              id: event.pointerId, x: event.clientX, y: event.clientY,
              box: card.current.getBoundingClientRect(), stage: card.current.parentElement.getBoundingClientRect(),
            };
          }}
          onPointerMove={event => {
            const start = drag.current;
            if (!start || start.id !== event.pointerId) return;
            const { box, stage } = start;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (!preview && Math.hypot(dx, dy) < 4) return;
            setPreview({
              x: Math.max(stage.left - box.left, Math.min(dx, stage.right - box.right)),
              y: Math.max(stage.top - box.top, Math.min(dy, stage.bottom - box.bottom)),
              target: snapGraphInfo(event.clientX, event.clientY, stage),
            });
          }}
          onPointerUp={event => {
            if (drag.current?.id !== event.pointerId) return;
            if (preview) move(snapGraphInfo(event.clientX, event.clientY, drag.current.stage));
            cancelDrag();
          }}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
          onBlur={cancelDrag}
          onKeyDown={event => {
            if (drag.current && event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              cancelDrag();
              return;
            }
            const next = movePosition(position, event.key);
            if (!next || drag.current) return;
            event.preventDefault();
            move(next);
          }}>
          <GripVertical size={17} aria-hidden="true" />
        </button>
        <h3 id="wiki-graph-info-title" title={note.title} className="flex-1 truncate text-[14px] font-semibold text-zinc-100">{note.title}</h3>
        <button id="wiki-graph-close" type="button" aria-label="Exit focus" title="Exit focus (Esc)"
          className="grid size-[24px] shrink-0 place-items-center rounded hover:bg-zinc-800 focus-visible:outline-sky-400" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <p id="wiki-graph-info-path" title={note.path} className={cn("truncate text-[11px] text-zinc-400", preview && "text-sky-300")}>
        {preview?.target ?? note.path}
      </p>
      <dl className="my-3 grid grid-cols-2 gap-y-1 border-y border-zinc-800 py-2 tabular-nums">
        <div title="Notes linked directly in either direction">
          <dt className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-sky-300" />1st degree</dt>
          <dd id="wiki-graph-first-degree" className="text-[18px] font-semibold text-zinc-100">{first.size}</dd>
        </div>
        <div title="Notes exactly two links away">
          <dt className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-violet-300" />2nd degree</dt>
          <dd id="wiki-graph-second-degree" className="text-[18px] font-semibold text-zinc-100">{second.size}</dd>
        </div>
        <div className="flex gap-1 text-zinc-400"><dt>Incoming</dt><dd className="text-zinc-200">{incoming}</dd></div>
        <div className="flex gap-1 text-zinc-400"><dt>Outgoing</dt><dd className="text-zinc-200">{outgoing}</dd></div>
      </dl>
      {second.size > 0 && (
        <label className="mb-3 flex cursor-pointer items-center gap-2">
          <input id="wiki-graph-show-second" type="checkbox" className="accent-sky-400" checked={expanded}
            onChange={event => onExpand(event.target.checked)} />
          Show 2nd degree
        </label>
      )}
      <button id="wiki-graph-open" key={note.path} type="button" autoFocus={keyboard} onClick={() => onOpen(note.absolute)}
        className="flex w-full items-center justify-center gap-1 rounded bg-sky-400 px-2.5 py-1.5 font-medium text-zinc-950 hover:bg-sky-300 focus-visible:outline-sky-400">
        Open note <ArrowUpRight size={14} aria-hidden="true" />
      </button>
    </aside>
  );
}
