import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, Scan } from "lucide-react";
import { cn } from "@/lib/cn";
import { adjacentGraphIds, fitCamera, fitGraph, focusLayout, forceLayout, graphLabels, graphNeighborhood, zoomAt, type GraphLink } from "@/lib/wiki-graph-layout";
import { graphEdges, type VaultNote } from "@/lib/wiki-index";
import { bindWikiMouseNav } from "@/lib/wiki-nav";
import { GraphNoteInfo } from "./GraphNoteInfo";

const tool = "inline-flex h-6 min-w-6 items-center justify-center rounded text-zinc-300 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-40";
const arrows = new Map([["ArrowLeft", [48, 0]], ["ArrowRight", [-48, 0]], ["ArrowUp", [0, 48]], ["ArrowDown", [0, -48]]]);

type GraphVisit = { path: string; camera: typeof fitCamera; expanded: boolean };

function GraphNotePreview({ point, size, links }: {
  point: { note: VaultNote; x: number; y: number };
  size: { width: number; height: number };
  links: readonly GraphLink[];
}) {
  const [ready, setReady] = useState(false);
  const { note, x, y } = point;
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 150);
    return () => window.clearTimeout(timer);
  }, []);
  const stats = useMemo(() => ready ? graphNeighborhood(note.path, links) : null, [ready, note.path, links]);
  if (!stats) return null;
  const width = Math.min(232, size.width - 12);
  const left = Math.max(6, Math.min(x - width / 2, size.width - width - 6));
  const vertical = y >= size.height / 2 ? { bottom: size.height - y + 14 } : { top: y + 14 };
  return (
    <div id="wiki-graph-preview" role="tooltip" style={{ left, width, ...vertical }}
      className="pointer-events-none absolute z-20 rounded-md border border-zinc-700 bg-zinc-900 px-[10px] py-[6px] text-[11px] leading-[16px] text-zinc-300 shadow-lg">
      <div className="truncate text-[13px] font-semibold text-zinc-100">{note.title}</div>
      <div className="truncate text-zinc-400">{note.path}</div>
      <div className="mt-[2px] flex justify-between gap-1 tabular-nums">
        <span>1st degree <b className="text-sky-300">{stats.first.size}</b></span>
        <span>2nd degree <b className="text-violet-300">{stats.second.size}</b></span>
      </div>
    </div>
  );
}

export function GraphCanvas({ notes, active, onOpen }: {
  notes: VaultNote[];
  active: string;
  onOpen: (path: string) => void;
}) {
  const region = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [camera, setCamera] = useState(fitCamera);
  const [isolation, setIsolation] = useState<{ path: string; previous: typeof fitCamera; keyboard: boolean } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [history, setHistory] = useState<{ back: GraphVisit[]; forward: GraphVisit[] }>({ back: [], forward: [] });
  const [hover, setHover] = useState("");
  const [focus, setFocus] = useState("");
  const zoom = (factor: number) => setCamera(view => zoomAt(view, factor));

  useLayoutEffect(() => {
    const el = pane.current!;
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    resize.observe(el);
    function wheel(event: WheelEvent) {
      if (!event.deltaY) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = el.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
      const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 16);
      const factor = Math.exp(-Math.max(-0.4, Math.min(0.4, delta * (event.ctrlKey ? 0.01 : 0.002))));
      setCamera(view => zoomAt(view, factor, anchor));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, []);

  const graph = useMemo(() => {
    const index = new Map(notes.map((note, i) => [note.path, i]));
    const links = graphEdges(notes).filter(edge => index.has(edge.to));
    return { index, links, points: forceLayout(notes.map(note => note.path), links) };
  }, [notes]);
  const detail = useMemo(() => {
    if (!isolation) return null;
    const i = graph.index.get(isolation.path);
    return i === undefined ? null : {
      note: notes[i], keyboard: isolation.keyboard, ...graphNeighborhood(isolation.path, graph.links),
    };
  }, [graph, isolation, notes]);

  function snapshot(): GraphVisit {
    return { path: isolation?.path ?? "", camera, expanded };
  }

  function showVisit(visit: GraphVisit, keyboard = false) {
    setIsolation(visit.path ? { path: visit.path, previous: isolation?.previous ?? camera, keyboard } : null);
    setCamera(visit.camera);
    setExpanded(visit.expanded);
    setHover("");
    setFocus("");
    if (!keyboard) pane.current?.focus({ preventScroll: true });
  }

  function visitNode(path: string, keyboard: boolean) {
    // Keep the initial overview, but skip intermediate overviews between node visits.
    const back = isolation || !history.back.length ? [...history.back, snapshot()] : history.back;
    setHistory({ back, forward: [] });
    showVisit({ path, camera: fitCamera, expanded: false }, keyboard);
  }

  function exitFocus() {
    if (!isolation) return;
    setHistory({ back: [...history.back, snapshot()], forward: [] });
    showVisit({ path: "", camera: isolation.previous, expanded: false });
  }

  const navigate = useEffectEvent((delta: -1 | 1) => {
    const from = delta < 0 ? history.back : history.forward;
    const to = delta < 0 ? history.forward : history.back;
    let index = from.length - 1;
    while (index >= 0 && from[index].path && !graph.index.has(from[index].path)) index--;
    if (index < 0) return;
    const remaining = from.slice(0, index);
    const visited = [...to, snapshot()];
    setHistory(delta < 0 ? { back: remaining, forward: visited } : { back: visited, forward: remaining });
    showVisit(from[index]);
  });

  const hasHistory = history.back.length > 0 || history.forward.length > 0;
  useLayoutEffect(() => {
    // Keep the wheel burst filter mounted across consecutive node changes.
    if (hasHistory) return bindWikiMouseNav(region.current!, navigate);
  }, [hasHistory]);

  // An external rename or deletion can invalidate the selection while the graph is open.
  useLayoutEffect(() => {
    if (isolation && !detail) {
      setCamera(isolation.previous);
      setIsolation(null);
    }
  }, [isolation, detail]);

  const fitted = useMemo(() => {
    if (detail) return focusLayout(detail.note.path, size, detail.first, expanded ? detail.second : undefined);
    return new Map(fitGraph(graph.points, size).map((p, i) => [notes[i].path, p]));
  }, [detail, expanded, graph, notes, size]);
  const edges = useMemo(() => detail
    ? graph.links.filter(({ from, to }) => fitted.has(from) && fitted.has(to))
    : graph.links, [detail, fitted, graph]);
  const points = useMemo(() => new Map(Array.from(fitted, ([id, p]) => {
    const i = graph.index.get(id)!;
    const note = notes[i];
    const degree = graph.points[i].degree;
    const current = detail ? note === detail.note : note.absolute === active;
    return [id, {
      id, note, i, degree, current,
      x: size.width / 2 + camera.x + p.x * camera.zoom,
      y: size.height / 2 + camera.y + p.y * camera.zoom,
      priority: current ? Infinity : degree,
      labelWidth: Math.min(110 + 28 * camera.zoom, note.title.length * 7 + 14),
    }];
  })), [active, camera, detail, fitted, graph, notes, size]);
  const visible = useMemo(() => [...points.values()].filter(p => p.x >= 0 && p.x <= size.width && p.y >= 0 && p.y <= size.height), [points, size]);
  const labels = useMemo(() => graphLabels(visible, size), [visible, size]);
  const target = visible.find(p => p.id === (hover || focus));
  const preview = target?.note === detail?.note ? undefined : target;
  const selected = detail ? points.get(detail.note.path) : target ?? visible.find(p => p.current);
  const density = Math.min(1, Math.sqrt(size.width * size.height / visible.length) / 48);
  const selectedId = selected?.id;
  const neighbors = useMemo(() => detail?.first ?? (selectedId
    ? adjacentGraphIds(new Set([selectedId]), graph.links)
    : new Set<string>()), [detail, graph, selectedId]);
  const hint = detail ? "Tilt wheel to go back or forward · Esc to exit focus"
    : notes.length + (notes.length === 1 ? " note" : " notes") + " · Click to focus · Scroll to zoom · Drag to pan";

  return (
    <div ref={region} className="@container flex flex-1 flex-col" onKeyDown={event => {
      if (detail && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        exitFocus();
      }
    }}>
      <div id="wiki-graph-stage" className="flex flex-1 flex-col rounded-md @min-[560px]:has-[aside[data-side]]:flex-row"
        onClick={event => { if (event.target === event.currentTarget) exitFocus(); }}
        style={{ backgroundImage: "radial-gradient(circle, color-mix(in srgb, var(--app-zinc-500) 18%, transparent) 1px, transparent 1px)", backgroundSize: "20px 20px" }}>
        {detail && (
          <GraphNoteInfo {...detail} expanded={expanded} onOpen={onOpen} onClose={exitFocus}
            onExpand={show => { setExpanded(show); setCamera(fitCamera); }} />
        )}
        <div
          id="wiki-graph-canvas"
          ref={pane}
          tabIndex={0}
          role="group"
          aria-label="Graph. Select a note to focus its connections. Escape to exit. Scroll to zoom, drag to pan, or use plus, minus, arrow keys and 0 to fit."
          className="relative min-h-[160px] min-w-0 flex-1 cursor-grab touch-none overflow-clip rounded select-none focus-visible:outline-1 focus-visible:outline-sky-500 active:cursor-grabbing"
          onKeyDown={event => {
            if (event.ctrlKey || event.altKey || event.metaKey) return;
            const pan = arrows.get(event.key);
            if (pan) setCamera(view => ({ ...view, x: view.x + pan[0], y: view.y + pan[1] }));
            else if (event.key === "Escape" && !detail && preview) {
              setHover("");
              setFocus("");
            }
            else if (event.key === "+" || event.key === "=") zoom(1.25);
            else if (event.key === "-") zoom(0.8);
            else if (event.key === "0") setCamera(fitCamera);
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            setHover("");
            setFocus("");
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
            const button = (event.target as Element).closest("button");
            (button ?? event.currentTarget).setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const start = drag.current;
            if (!start || start.id !== event.pointerId) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (!start.moved && Math.hypot(dx, dy) < 4) return;
            // Transfer capture only after a drag so clicking a note still selects it.
            if (!start.moved) event.currentTarget.setPointerCapture(event.pointerId);
            start.moved = true;
            start.x = event.clientX;
            start.y = event.clientY;
            setCamera(view => ({ ...view, x: view.x + dx, y: view.y + dy }));
          }}
          onPointerUp={event => {
            const start = drag.current;
            if (start?.id !== event.pointerId) return;
            drag.current = null;
            if (!start.moved && event.target === event.currentTarget) exitFocus();
          }}
          onPointerCancel={() => { drag.current = null; }}
        >
          <svg id="wiki-graph-svg" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
            {edges.map(({ from, to }, index) => {
              const a = points.get(from)!;
              const b = points.get(to)!;
              const lit = from === selected?.id || to === selected?.id;
              return (
                <line id={"wiki-graph-edge-" + index} key={index}
                  x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                  className={cn("stroke-zinc-500", lit ? "stroke-sky-400/70" : detail ? "stroke-violet-300/35" : target ? "opacity-15" : "opacity-35")} />
              );
            })}
          </svg>
          {visible.map(({ note, id, i, degree, current, x, y }) => {
            const highlighted = target?.id === id;
            const diameter = current ? (detail ? 16 : 13) : Math.max(3, density * Math.min(12, (detail ? 8 : 6) + Math.sqrt(degree) * 1.4));
            const label = labels.get(id);
            return (
              <button
                id={"wiki-graph-node-" + i}
                key={id}
                type="button"
                aria-label={note.title}
                aria-pressed={detail?.note === note}
                aria-describedby={preview?.id === id ? "wiki-graph-preview" : undefined}
                className={cn("absolute grid size-[20px] cursor-pointer place-items-center rounded-full focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-sky-400",
                  current && "z-1",
                  !detail && target && !highlighted && !neighbors.has(id) && !current && "opacity-40")}
                style={{ left: x - 10, top: y - 10 }}
                onPointerEnter={event => {
                  if (event.pointerType !== "touch" && !event.buttons) setHover(id);
                }}
                onPointerLeave={() => setHover("")}
                onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setFocus(id); }}
                onBlur={() => setFocus("")}
                onClick={event => {
                  if (detail && current) return exitFocus();
                  visitNode(id, event.detail === 0);
                }}
              >
                <span id={"wiki-graph-dot-" + i} style={{ width: diameter, height: diameter }}
                  className={cn("rounded-full", degree ? "bg-zinc-400" : "bg-zinc-500",
                    neighbors.has(id) && "bg-sky-300", detail?.second.has(id) && "bg-violet-300",
                    (current || highlighted) && "ring-4 ring-sky-400/20", (current || (!detail && highlighted)) && "bg-sky-400")} />
                {label && (
                  <span id={"wiki-graph-label-" + i}
                    className={cn("absolute truncate rounded-sm bg-zinc-950/85 px-1 text-center text-[12px] leading-[18px] text-zinc-300",
                      (current || highlighted) && "font-medium text-sky-300")}
                    style={{ left: label.x - x + 10, top: label.y - y + 10, width: label.width }}>
                    {note.title}
                  </span>
                )}
              </button>
            );
          })}
          {preview && <GraphNotePreview key={preview.id} point={preview} size={size} links={graph.links} />}
        </div>
      </div>
      <div id="wiki-graph-toolbar" className="mt-2 flex shrink-0 items-center gap-1 border-t border-zinc-800 pt-2 text-[11px]">
        <span id="wiki-graph-summary" className="min-w-0 flex-1 truncate text-zinc-400" title={selected?.id}>
          {selected && <span id="wiki-graph-selection" className="text-sky-300">{selected.note.title} · </span>}
          {target && (!detail || target !== selected) ? target.id : hint}
        </span>
        <button id="wiki-graph-zoom-out" type="button" title="Zoom out (-)" aria-label="Zoom out" className={tool} disabled={camera.zoom <= 0.25} onClick={() => zoom(0.8)}>
          <Minus size={14} />
        </button>
        <span id="wiki-graph-zoom" className="w-10 text-center text-zinc-300 tabular-nums">{Math.round(camera.zoom * 100)}%</span>
        <button id="wiki-graph-zoom-in" type="button" title="Zoom in (+)" aria-label="Zoom in" className={tool} disabled={camera.zoom >= 32} onClick={() => zoom(1.25)}>
          <Plus size={14} />
        </button>
        <button id="wiki-graph-fit" type="button" title="Fit graph (0)" className={cn(tool, "gap-1 px-1.5")} onClick={() => setCamera(fitCamera)}>
          <Scan size={14} /> Fit
        </button>
      </div>
    </div>
  );
}
