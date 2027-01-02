import { GripVertical, Settings } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/cn";
import {
  WIKI_RAIL_ITEMS, wikiRailBands,
  type DataviewPanelSpec, type WikiRailBand, type WikiRailEntry, type WikiRailItem, type WikiRailSide, type WikiRailState,
} from "@/lib/wiki-vault";
import { SettingsSwitch } from "../Settings/SettingsSwitch";
import { wikiRailMeta } from "./ActivityRail";
import { moduleKeywords } from "./settings";

export type ModuleSettingsProps = {
  rails: WikiRailState;
  onToggleIcon: (item: WikiRailEntry) => void;
  onMoveItem: (item: WikiRailItem, side: WikiRailSide, index: number | undefined, band: WikiRailBand) => void;
};

const positions = [
  { side: "left", band: "top", label: "Left / top" },
  { side: "left", band: "center", label: "Left / center" },
  { side: "left", band: "bottom", label: "Left / bottom" },
  { side: "right", band: "top", label: "Right / top" },
  { side: "right", band: "center", label: "Right / center" },
  { side: "right", band: "bottom", label: "Right / bottom" },
] as const;
function moduleMeta(item: WikiRailEntry, panels: DataviewPanelSpec[]) {
  return item === "settings" ? { label: "Settings", icon: Settings } : wikiRailMeta(item, panels);
}
type Position = typeof positions[number];
type DropTarget = { item: WikiRailItem; position: Position; index: number; after: boolean };
type Drag = { item: WikiRailItem; x: number; y: number; target: DropTarget | null };

export function matchingModules(query: string, panels: DataviewPanelSpec[]) {
  const entries: WikiRailEntry[] = [...WIKI_RAIL_ITEMS, ...panels.map(panel => panel.id), "settings"];
  const tokens = query.toLowerCase().trim().split(/\s+/);
  return entries.filter(item => {
    const text = "modules activity rail " + moduleKeywords + " " + item + " " + moduleMeta(item, panels).label.toLowerCase();
    return tokens.every(token => text.includes(token));
  });
}

export function ModuleSettings({ rails, items, onToggleIcon, onMoveItem, onShowAll }: ModuleSettingsProps & {
  items: WikiRailEntry[];
  onShowAll: () => void;
}) {
  const filtered = items.length !== WIKI_RAIL_ITEMS.length + rails.dataviewPanels.length + 1;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const pendingMove = useRef<{ item: WikiRailItem; control: "handle" | "position" } | null>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), [filtered]);
  const bands = {
    left: wikiRailBands(rails.left.order, rails.left.topCount, rails.left.centerCount),
    right: wikiRailBands(rails.right.order, rails.right.topCount, rails.right.centerCount),
  };

  const rows = positions.flatMap(position =>
    bands[position.side][position.band].map((item, index) => ({ item, position, index })),
  );

  useLayoutEffect(() => {
    if (!pendingMove.current) return;
    const { item, control } = pendingMove.current;
    pendingMove.current = null;
    const result = rows.find(row => row.item === item);
    if (!result) return;
    const { position, index } = result;
    const count = bands[position.side][position.band].length;
    setAnnouncement(moduleMeta(item, rails.dataviewPanels).label + " moved to " + position.label + ", position " + (index + 1) + " of " + count);
    const id = "wiki-module-" + item;
    document.getElementById(id + "-" + control)?.focus({ preventScroll: true });
    document.getElementById(id)?.scrollIntoView({ block: "nearest" });
  }, [rails]);

  function move(item: WikiRailItem, target: Position, index?: number) {
    const from = bands[target.side][target.band].indexOf(item);
    if (from >= 0 && (index === from || index === from + 1)) return;
    pendingMove.current = { item, control: index === undefined ? "position" : "handle" };
    onMoveItem(item, target.side, index, target.band);
  }

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, item: WikiRailItem) {
    if (event.button !== 0 || cancelDrag.current) return;
    const scroller = event.currentTarget.closest<HTMLElement>("#wiki-settings-results");
    const { pointerId, clientX: startX, clientY: startY } = event;
    const controller = new AbortController();
    const { signal } = controller;
    let frame = 0;
    let moved = false;

    function targetAt(x: number, y: number): DropTarget | null {
      const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-module-row]");
      if (!hit) return null;
      const target = rows.find(row => row.item === hit.dataset.moduleRow);
      if (!target || target.item === item) return null;
      const rect = hit.getBoundingClientRect();
      const offset = y - (rect.top + rect.height / 2);
      const after = Math.abs(offset) < 1 ? y > startY : offset > 0;
      return { ...target, after, index: target.index + (after ? 1 : 0) };
    }

    function update(x: number, y: number) {
      setDrag({ item, x, y, target: targetAt(x, y) });
      if (!scroller) return;
      const bounds = scroller.getBoundingClientRect();
      if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
      const delta = y < bounds.top + 28 ? -6 : y > bounds.bottom - 28 ? 6 : 0;
      const before = scroller.scrollTop;
      scroller.scrollTop += delta;
      if (scroller.scrollTop !== before) frame = requestAnimationFrame(() => update(x, y));
    }

    function stop() {
      controller.abort();
      cancelAnimationFrame(frame);
      cancelDrag.current = null;
      if (moved) document.body.classList.remove("tab-dragging");
      setDrag(null);
    }
    cancelDrag.current = stop;
    window.addEventListener("pointermove", pointer => {
      if (pointer.pointerId !== pointerId) return;
      if (!moved) {
        if (Math.hypot(pointer.clientX - startX, pointer.clientY - startY) < 4) return;
        moved = true;
        document.body.classList.add("tab-dragging");
      }
      cancelAnimationFrame(frame);
      update(pointer.clientX, pointer.clientY);
    }, { signal });
    window.addEventListener("pointerup", pointer => {
      if (pointer.pointerId !== pointerId) return;
      const target = moved && targetAt(pointer.clientX, pointer.clientY);
      stop();
      if (target) move(item, target.position, target.index);
    }, { signal });
    window.addEventListener("pointercancel", stop, { signal });
    window.addEventListener("blur", stop, { signal });
    window.addEventListener("keydown", key => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      stop();
    }, { capture: true, signal });
  }

  function row(item: WikiRailEntry, position?: Position, index = 0) {
    if (!items.includes(item)) return null;
    const id = "wiki-module-" + item;
    const { label, icon: Icon } = moduleMeta(item, rails.dataviewPanels);
    const shown = !rails.hidden.includes(item);
    return (
      <div id={id} key={item} data-module-row={position && item}
        className={cn("relative flex min-h-11 flex-wrap items-center gap-2 py-1.5", drag?.item === item && "opacity-40")}>
        {drag?.target?.item === item && (
          <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 h-0.5 rounded bg-sky-400",
            drag.target.after ? "bottom-0" : "top-0")} />
        )}
        {!filtered && (item !== "settings" && position ? (
          <button id={id + "-handle"} type="button" aria-label={"Reorder " + label}
            title="Drag to reorder or use the up and down arrow keys" aria-keyshortcuts="ArrowUp ArrowDown"
            className="grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-500"
            onPointerDown={event => startDrag(event, item)}
            onKeyDown={event => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              if (cancelDrag.current) return;
              const down = event.key === "ArrowDown";
              if (down ? index === bands[position.side][position.band].length - 1 : index === 0) return;
              // The insertion index counts the source row until the move is committed.
              move(item, position, down ? index + 2 : index - 1);
            }}>
            <GripVertical size={16} aria-hidden="true" />
          </button>
        ) : <span aria-hidden="true" className="w-7 shrink-0" />)}
        <label id={id + "-label"} htmlFor={id + "-switch"}
          className={cn("flex flex-1 basis-28 cursor-pointer items-center gap-2 text-sm", shown ? "text-zinc-200" : "text-zinc-400")}>
          <Icon size={15} aria-hidden="true" className="shrink-0 text-zinc-400" />
          <span className="break-all">{label}</span>
        </label>
        <div id={id + "-controls"} className="ml-auto flex items-center gap-2">
          {item !== "settings" && position ? (
            <select id={id + "-position"} aria-label={label + " position"} value={position.label}
              className="h-7 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-200 outline-none focus:border-sky-500"
              onChange={event => move(item, positions[event.currentTarget.selectedIndex])}>
              {positions.map(target => <option key={target.label} value={target.label}>{target.label}</option>)}
            </select>
          ) : (
            <span id={id + "-position"} className="text-xs text-zinc-400">Left / actions (fixed)</span>
          )}
          <SettingsSwitch id={id + "-switch"} aria-label={"Show " + label + " on the activity rail"}
            checked={shown} onChange={() => onToggleIcon(item)} />
        </div>
      </div>
    );
  }

  return (
    <>
      <div id="wiki-modules-help" className="flex flex-wrap items-center justify-between gap-2 pb-2 text-xs leading-5 text-zinc-400">
        <p>{filtered ? "Choose which icons appear on this vault’s activity rails." : "Drag the handles to reorder icons or move them between rails."}</p>
        <span role="status" className="sr-only">{announcement}</span>
        {drag && (
          <div id="wiki-module-drag-ghost" aria-hidden="true" style={{ left: drag.x + 10, top: drag.y + 12 }}
            className="pointer-events-none fixed z-50 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 shadow-lg">
            {moduleMeta(drag.item, rails.dataviewPanels).label}{drag.target && " · " + drag.target.position.label}
          </div>
        )}
        {filtered && <button id="wiki-modules-all" type="button" className="text-sky-400 hover:underline" onClick={onShowAll}>
          Show all to reorder
        </button>}
      </div>
      {rows.map(({ item, position, index }) => row(item, position, index))}
      {row("settings")}
    </>
  );
}
