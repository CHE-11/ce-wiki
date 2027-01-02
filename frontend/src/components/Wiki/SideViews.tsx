import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { SearchOptions } from "../../../../types/workbench";
import SearchWorker from "../../workers/wiki-search.worker?worker";
import type { SearchResponse } from "../../workers/wiki-search.worker";
import { vaultSearch } from "@/lib/git-client";
import { filterDataviewResult, runDataviewQuery, type DataviewResult } from "@/lib/wiki-dataview";
import { isVaultNote } from "@/lib/wiki-links";
import { localGraphIds } from "@/lib/wiki-graph-layout";
import { selectionStats } from "@/lib/wiki-file-info";
import { joinPath } from "@/lib/paths";
import {
  backlinks,
  brokenLinks,
  graphEdges,
  orphanNotes,
  outgoing,
  searchNoteHits,
  tagIndex,
  unlinkedMentions,
  type VaultNote,
} from "@/lib/wiki-index";
import { highlightSearchHit, searchHighlights } from "@/lib/wiki-search";
import { cn } from "@/lib/cn";
import { listNoteSnapshots, readVaultText, type NoteSnapshot, type SavedQuery } from "@/lib/wiki-vault-io";
import { DataviewHelp } from "./DataviewHelp";
import { DataviewPanelDialog } from "./DataviewPanelDialog";
import { highlightedText, SearchFields } from "./SearchFields";
import { GraphCanvas } from "./GraphCanvas";

type Open = (path: string) => void;
type HoverNote = (note: VaultNote | null, x: number, y: number, open?: boolean) => void;

export function SearchView({ root, notes, unsaved, current, revision, onOpen, onAsk, onHover }: {
  root: string;
  notes: VaultNote[];
  /** Notes with unsaved text. The index holds only what is on disk, so these are searched here. */
  unsaved: string[];
  /** Notes linked to this one rank higher. */
  current: string | null;
  /** Grows when the index has new content. */
  revision: number;
  onOpen: (path: string, heading?: string) => void;
  onAsk: (question: string) => void;
  onHover?: HoverNote;
}) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<SearchOptions>({ caseSensitive: false, wholeWord: false, regex: false, include: "", exclude: "" });
  const wanted = options.regex ? query : query.trim();
  // The ranked index limits results before filtering. Search the full draft-aware catalog for custom matches.
  const filtered = options.include.trim() || options.exclude.trim();
  const customMatch = wanted && (options.caseSensitive || options.wholeWord || options.regex);
  const catalog = filtered || customMatch ? notes : null;
  const rankFrom = catalog ? null : current;
  const indexVersion = catalog ? 0 : revision;
  const request = useMemo(() => ({ root, wanted, options, catalog, rankFrom, indexVersion }), [root, wanted, options, catalog, rankFrom, indexVersion]);
  const [result, setResult] = useState<{ request: typeof request; response: SearchResponse } | null>(null);
  const found = result?.request === request ? result.response : null;
  const pending = Boolean(root && (wanted || catalog) && !found);
  useEffect(() => {
    const { root, wanted, catalog, options, rankFrom } = request;
    if (!root || (!wanted && !catalog)) {
      setResult(null);
      return;
    }
    let latest = true;
    let worker: Worker | undefined;
    let timeout: number | undefined;
    function finish(response: SearchResponse) {
      window.clearTimeout(timeout);
      worker?.terminate();
      if (latest) setResult({ request, response });
    }
    const timer = window.setTimeout(() => {
      if (!catalog) {
        void vaultSearch(root, wanted, rankFrom)
          .then(hits => finish({ hits, error: "" }))
          .catch(reason => finish({ hits: [], error: String(reason) }));
        return;
      }
      try {
        worker = new SearchWorker();
        worker.onmessage = (event: MessageEvent<SearchResponse>) => finish(event.data);
        worker.onerror = event => finish({ hits: [], error: event.message || "Could not search notes." });
        timeout = window.setTimeout(() => finish({ hits: [], error: "Search timed out. Narrow the pattern and try again." }), 5000);
        worker.postMessage({ notes: catalog.map(({ path, title, tags, text, headings }) => ({ path, title, tags, text, headings })), query: wanted, options });
      } catch (reason) {
        finish({ hits: [], error: String(reason) });
      }
    }, 120);
    return () => {
      latest = false;
      window.clearTimeout(timer);
      window.clearTimeout(timeout);
      worker?.terminate();
    };
  }, [request]);
  const hits = useMemo(() => {
    if (pending || (catalog && found?.error)) return [];
    const highlight = searchHighlights(catalog ? "" : wanted);
    const local = (list: VaultNote[]) => searchNoteHits(list, wanted).map(({ note, snippet }) => ({
      note, heading: "", snippet, highlights: highlightSearchHit(highlight, note, "", snippet),
    }));
    if (!found || found.error) return local(notes);
    const byPath = new Map(notes.map(note => [note.path, note]));
    const matches = found.hits.flatMap(hit => {
      const note = byPath.get(hit.path);
      if (!note || (!catalog && unsaved.includes(hit.path))) return [];
      const { heading, snippet } = hit;
      const highlights = hit.highlights ?? highlightSearchHit(highlight, note, heading, snippet);
      return [{ note, heading, snippet, highlights }];
    });
    return catalog ? matches : [...local(notes.filter(note => unsaved.includes(note.path))), ...matches];
  }, [notes, unsaved, wanted, found, catalog, pending]);
  return (
    <div id="wiki-search-view" className="flex min-h-0 flex-1 flex-col">
      <SearchFields
        query={query}
        options={options}
        status={pending ? "Searching…" : catalog && found?.error ? "Search failed" : hits.length + (hits.length === 1 ? " note" : " notes")}
        onQuery={setQuery}
        onOptions={setOptions}
        onEnter={() => { if (wanted && hits[0]) onOpen(hits[0].note.absolute, hits[0].heading || undefined); }}
      />
      {wanted && !options.regex && (
        <button id="wiki-search-ask" type="button" className="mx-2 mb-1 truncate rounded px-2 py-1 text-left text-xs text-zinc-300 hover:bg-zinc-800 focus-visible:outline focus-visible:outline-sky-400" onClick={() => onAsk(wanted)}>Ask vault: {wanted}</button>
      )}
      {found?.error && <p id="wiki-search-error" role="alert" className="px-3 pb-1 text-[11px] break-words text-amber-200">{!catalog && "Ranked search is unavailable, so these are plain matches. "}{found.error}</p>}
      <div id="wiki-search-results" className="min-h-0 flex-1 overflow-auto">
        {hits.map((hit, index) => (
          <button
            id={"wiki-search-hit-" + index}
            key={hit.note.path + "#" + hit.heading + index}
            type="button"
            title={hit.note.path}
            className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800 focus-visible:outline focus-visible:-outline-offset-1 focus-visible:outline-sky-400"
            onMouseEnter={event => onHover?.(hit.note, event.clientX, event.clientY, event.ctrlKey || event.metaKey)}
            onMouseMove={event => (event.ctrlKey || event.metaKey) && onHover?.(hit.note, event.clientX, event.clientY, true)}
            onMouseLeave={() => onHover?.(null, 0, 0)}
            onClick={event => {
              if (event.ctrlKey || event.metaKey) onHover?.(hit.note, event.clientX, event.clientY, true);
              onOpen(hit.note.absolute, hit.heading || undefined);
            }}
          >
            <span id={"wiki-search-title-" + index} className="block truncate text-xs text-zinc-100">
              {highlightedText("wiki-search-title-" + index, hit.note.title, hit.highlights.title)}
              {hit.heading && hit.heading !== hit.note.title && (
                <span id={"wiki-search-heading-" + index} className="text-zinc-500">
                  {" › "}{highlightedText("wiki-search-heading-" + index, hit.heading, hit.highlights.heading)}
                </span>
              )}
            </span>
            <span id={"wiki-search-snippet-" + index} className="block truncate text-[11px] text-zinc-500">
              {highlightedText("wiki-search-snippet-" + index, hit.snippet, hit.highlights.snippet, true)}
            </span>
          </button>
        ))}
        {!pending && !hits.length && !found?.error && <p id="wiki-search-empty" className="p-3 text-xs text-zinc-500">No matching notes.</p>}
      </div>
    </div>
  );
}

export function TagsView({ notes, onOpen, onHoverTag }: { notes: VaultNote[]; onOpen: Open; onHoverTag?: (tag: string | null, x: number, y: number, open?: boolean) => void }) {
  const tags = useMemo(() => tagIndex(notes), [notes]);
  const [active, setActive] = useState("");
  const tagged = notes.filter(note => note.tags.includes(active));
  return (
    <div id="wiki-tags-view" className="flex min-h-0 flex-1 flex-col overflow-auto">
      {tags.map(([tag, paths], index) => (
        <button
          id={"wiki-tag-" + index}
          key={tag}
          type="button"
          className={cn("flex items-center justify-between px-3 py-1 text-left text-xs", active === tag ? "bg-zinc-800 text-white" : "text-zinc-300 hover:bg-zinc-800")}
          onMouseEnter={event => onHoverTag?.(tag, event.clientX, event.clientY, event.ctrlKey || event.metaKey)}
          onMouseMove={event => (event.ctrlKey || event.metaKey) && onHoverTag?.(tag, event.clientX, event.clientY, true)}
          onMouseLeave={() => onHoverTag?.(null, 0, 0)}
          onClick={event => {
            if (event.ctrlKey || event.metaKey) onHoverTag?.(tag, event.clientX, event.clientY, true);
            setActive(tag);
          }}
        >
          <span id={"wiki-tag-name-" + index}>#{tag}</span>
          <span id={"wiki-tag-count-" + index} className="text-zinc-500">{paths.length}</span>
        </button>
      ))}
      {!tags.length && <p id="wiki-tags-empty" className="p-3 text-xs text-zinc-500">No tags yet. Add #tags or frontmatter tags.</p>}
      {active && tagged.map((note, index) => (
        <button id={"wiki-tag-note-" + index} key={note.path} type="button" className="px-5 py-1 text-left text-xs text-sky-300 hover:underline" onClick={() => onOpen(note.absolute)}>{note.title}</button>
      ))}
    </div>
  );
}

export function GraphView({ notes, active, local, setLocal, onOpen }: {
  notes: VaultNote[];
  active: string;
  local: boolean;
  setLocal: (local: boolean) => void;
  onOpen: Open;
}) {
  const [orphans, setOrphans] = useState(true);
  const [tag, setTag] = useState("");
  const [folder, setFolder] = useState("");
  const activeNote = notes.find(note => note.absolute === active);
  const tags = useMemo(() => tagIndex(notes).map(([name]) => name), [notes]);
  const folders = useMemo(() => [...new Set(notes.map(note => note.path.split("/").slice(0, -1).join("/")).filter(Boolean))].sort(), [notes]);
  const shown = useMemo(() => {
    let pool = notes;
    if (tag) pool = pool.filter(note => note.tags.includes(tag));
    if (folder) pool = pool.filter(note => note.path === folder || note.path.startsWith(folder + "/"));
    if (!orphans) pool = pool.filter(note => note.inlinks.length || note.resolved.length);
    if (local && activeNote) {
      const keep = localGraphIds(activeNote.path, graphEdges(notes), 1);
      pool = pool.filter(note => keep.has(note.path));
    }
    return pool;
  }, [activeNote, folder, local, notes, orphans, tag]);
  return (
    <div id="wiki-graph-view" className="flex min-h-0 flex-1 flex-col overflow-auto p-2 select-none **:select-none">
      <div id="wiki-graph-filters" className="mb-2 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
        <label id="wiki-graph-local-label" className="flex items-center gap-2 text-[11px] text-zinc-400">
          <input id="wiki-graph-local" type="checkbox" checked={local} onChange={event => setLocal(event.target.checked)} />
          Local graph
        </label>
        <label id="wiki-graph-orphans-label" className="flex items-center gap-2 text-[11px] text-zinc-400">
          <input id="wiki-graph-orphans" type="checkbox" checked={orphans} onChange={event => setOrphans(event.target.checked)} />
          Show orphans
        </label>
        <select id="wiki-graph-tag" value={tag} className="min-w-0 max-w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200" onChange={event => setTag(event.target.value)}>
          <option id="wiki-graph-tag-all" value="">All tags</option>
          {tags.map(name => <option id={"wiki-graph-tag-" + name} key={name} value={name}>#{name}</option>)}
        </select>
        <select id="wiki-graph-folder" value={folder} className="min-w-0 max-w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200" onChange={event => setFolder(event.target.value)}>
          <option id="wiki-graph-folder-all" value="">All folders</option>
          {folders.map(name => <option id={"wiki-graph-folder-" + name} key={name} value={name}>{name}</option>)}
        </select>
      </div>
      {shown.length ? (
        <GraphCanvas
          key={JSON.stringify([local, local && active, orphans, tag, folder])}
          notes={shown}
          active={active}
          onOpen={onOpen}
        />
      ) : (
        <p id="wiki-graph-empty" className="p-2 text-xs text-zinc-400">
          {notes.length ? "No notes match. Try changing the graph filters." : "Open a vault with notes to see the graph."}
        </p>
      )}
    </div>
  );
}

function noteExtension(path: string) {
  return isVaultNote(path) ? path.slice(path.lastIndexOf(".")) : "";
}

function DataviewResults({ id, result, onOpen, custom }: { id: string; result: DataviewResult; onOpen: Open; custom: boolean }) {
  if (result.error) return <p id={id + "-error"} className="text-xs text-amber-300">{result.error}</p>;
  if (!result.rows.length) return <p id={id + "-empty"} className="text-xs text-zinc-500">No matches.</p>;
  if (result.groups?.length) {
    return (
      <div id={id}>
        {result.groups.map(group => (
          <div id={id + "-group-" + group.key} key={group.key} className="mb-2">
            <p id={id + "-group-title-" + group.key} className="px-1 py-1 text-[11px] text-zinc-500">{group.key}</p>
            <DataviewResults id={id + "-group-rows-" + group.key} result={{ ...result, groups: undefined, rows: group.rows }} onOpen={onOpen} custom={custom} />
          </div>
        ))}
      </div>
    );
  }
  if (result.query.kind === "LIST") {
    return (
      <div id={id}>
        {result.rows.map((row, index) => (
          <button id={id + "-row-" + index} key={row.note.path + index} type="button" title={custom ? row.note.path : undefined}
            className={cn("w-full px-1 py-1 text-left text-xs text-sky-300", custom ? "group flex items-center justify-between gap-2 rounded hover:bg-zinc-800" : "block hover:underline")}
            onClick={() => onOpen(row.note.absolute)}>
            {custom ? (
              <>
                <span className="truncate group-hover:underline">{row.note.title}</span>
                <span className="shrink-0 text-[11px] text-zinc-400">{noteExtension(row.note.path)}</span>
              </>
            ) : row.note.title}
          </button>
        ))}
      </div>
    );
  }
  const { columns } = result.query;
  return (
    <div id={id} className="overflow-x-auto">
      <table id={id + "-table"} className={cn("border-collapse text-[11px]", custom && "w-full")}>
        <thead id={id + "-head"}>
          <tr id={id + "-head-row"}>
            {columns.map(column => <th id={id + "-head-" + column} key={column} className="border border-zinc-700 px-1 py-0.5 text-left">{column}</th>)}
            {custom && <th scope="col" aria-label="File extension" className="sticky right-0 w-px border border-zinc-700 bg-chrome px-1 py-0.5 text-right">Ext.</th>}
          </tr>
        </thead>
        <tbody id={id + "-body"}>
          {result.rows.map((row, index) => (
            <tr id={id + "-row-" + index} key={row.note.path + ":" + index}>
              {columns.map(column => (
                <td id={id + "-cell-" + index + "-" + column} key={column} className="border border-zinc-800 px-1 py-0.5">
                  {column === "file.link" || column === "file.name" ? (
                    <button id={id + "-cell-link-" + index + "-" + column} type="button" className="text-sky-300 hover:underline" onClick={() => onOpen(row.note.absolute)}>{row.values[column] || row.note.title}</button>
                  ) : row.values[column]}
                </td>
              ))}
              {custom && <td className="sticky right-0 border border-zinc-800 bg-chrome px-1 py-0.5 text-right text-zinc-400">{noteExtension(row.note.path)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type DataviewProps = {
  notes: VaultNote[];
  current: VaultNote | null;
  onOpen: Open;
};

export function DataviewPanelResults({ id, query, notes, current, onOpen, custom = false }: DataviewProps & {
  id: string;
  query: string;
  custom?: boolean;
}) {
  const [filter, setFilter] = useState("");
  const results = useRef<HTMLDivElement>(null);
  const result = useMemo(() => runDataviewQuery(query, notes, current), [query, notes, current]);
  const filtered = useMemo(() => filterDataviewResult(result, filter), [result, filter]);
  function updateFilter(value: string) {
    setFilter(value);
    if (results.current) results.current.scrollTop = 0;
  }
  return (
    <>
      {custom && (
        <div className="relative shrink-0 px-3 py-2">
          <Search size={13} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-zinc-500" />
          <input id={id + "-filter"} type="search" aria-label="Filter panel results" placeholder="Filter results"
            autoComplete="off" spellCheck={false} value={filter}
            onChange={event => updateFilter(event.target.value)}
            onKeyDown={event => {
              if (event.key !== "Escape" || !filter || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              updateFilter("");
            }}
            className="h-7 w-full rounded border border-zinc-700 bg-zinc-950 pr-2 pl-7 text-xs text-zinc-100 outline-none focus:border-sky-500" />
        </div>
      )}
      <div ref={results} id={id + "-results"} className={cn("min-h-0 flex-1 overflow-auto", custom && "px-3 pb-2")}>
        <DataviewResults id={id + "-table"} result={filtered} onOpen={onOpen} custom={custom} />
      </div>
    </>
  );
}

export function DataviewPanel({ notes, current, saved = [], onOpen, onSaveQuery, onCreatePanel }: DataviewProps & {
  saved?: SavedQuery[];
  onSaveQuery?: (name: string, query: string) => void;
  onCreatePanel: (name: string, icon: string, query: string) => void;
}) {
  const [query, setQuery] = useState("TABLE file.mtime, file.tags\nSORT file.name ASC");
  const [ran, setRan] = useState(query);
  const [creating, setCreating] = useState(false);
  function createPanel() {
    setRan(query);
    if (!runDataviewQuery(query, [], current).error) setCreating(true);
  }
  return (
    <div id="wiki-dataview-panel" className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      <textarea id="wiki-dataview-query" aria-label="Dataview query" value={query} className="h-28 rounded border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-100 outline-none focus-visible:border-sky-400" onChange={event => setQuery(event.target.value)} />
      <div id="wiki-dataview-actions" className="flex flex-wrap gap-1">
        <button id="wiki-dataview-run" type="button" className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-100 hover:bg-zinc-700" onClick={() => setRan(query)}>Run query</button>
        <button id="wiki-dataview-save" type="button" className="rounded px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800" onClick={() => onSaveQuery?.(query.split("\n")[0] || "Query", query)}>Save query</button>
        <button id="wiki-dataview-create-panel" type="button" className="rounded px-2 py-1 text-left text-xs text-sky-300 hover:bg-zinc-800" onClick={createPanel}>Create Panel from Dataview</button>
      </div>
      {creating && <DataviewPanelDialog
        initialQuery={query}
        onClose={() => setCreating(false)}
        onSave={(name, icon, panelQuery) => { setCreating(false); onCreatePanel(name, icon, panelQuery); }}
      />}
      <DataviewHelp notes={notes} />
      {saved.map(item => (
        <button id={"wiki-dataview-saved-" + item.id} key={item.id} type="button" className="text-left text-[11px] text-zinc-400 hover:text-white" onClick={() => { setQuery(item.query); setRan(item.query); }}>{item.name}</button>
      ))}
      <DataviewPanelResults id="wiki-dataview" query={ran} notes={notes} current={current} onOpen={onOpen} />
    </div>
  );
}

export function BrokenLinksView({ notes, onOpen }: { notes: VaultNote[]; onOpen: Open }) {
  const rows = brokenLinks(notes);
  return (
    <div id="wiki-broken-view" className="min-h-0 flex-1 overflow-auto p-2">
      {rows.map((row, index) => (
        <button id={"wiki-broken-" + index} key={row.note.path + row.target} type="button" className="block w-full px-1 py-1 text-left text-xs text-amber-300 hover:underline" onClick={() => onOpen(row.note.absolute)}>
          {row.note.title} → {row.target}
        </button>
      ))}
      {!rows.length && <p id="wiki-broken-empty" className="text-xs text-zinc-500">No broken links.</p>}
    </div>
  );
}

type OrphanProps = {
  notes: VaultNote[];
  files: { root: string; paths: string[]; failed?: boolean } | null;
  excludeReferences: boolean;
  onOpen: Open;
};

function OrphanFiles({ notes, files, onOpen }: Omit<OrphanProps, "excludeReferences">) {
  const [result, setResult] = useState<{ paths: string[]; error?: boolean } | null>(null);
  useEffect(() => {
    setResult(null);
    if (!files || files.failed) return;
    let current = true;
    void import("@/lib/wiki-orphans").then(({ orphanFiles }) => {
      if (current) setResult({ paths: orphanFiles(notes, files.paths) });
    }).catch(() => {
      if (current) setResult({ paths: [], error: true });
    });
    return () => { current = false; };
  }, [files, notes]);

  if (files?.failed || result?.error) return <p className="text-xs text-amber-300">Could not check file references.</p>;
  if (!files || !result) return <p className="text-xs text-zinc-400">Checking file references…</p>;
  if (!result.paths.length) return <p id="wiki-orphan-files-empty" className="text-xs text-zinc-500">No orphan files.</p>;
  return result.paths.map((path, index) => (
    <button id={"wiki-orphan-file-" + index} key={path} type="button" title={path}
      className="block w-full px-1 py-1 text-left text-xs break-all text-sky-300 hover:underline"
      onClick={() => onOpen(joinPath(files.root, path))}>{path}</button>
  ));
}

export function OrphansView({ notes, files, excludeReferences, onOpen }: OrphanProps) {
  const [tab, setTab] = useState<"Notes" | "Files">("Notes");
  const rows = useMemo(() => orphanNotes(notes), [notes]);
  return (
    <div id="wiki-orphans-view" className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="Orphans" className="flex shrink-0 border-b border-zinc-800 px-2">
        {(["Notes", "Files"] as const).map(label => (
          <button id={"wiki-orphans-" + label.toLowerCase()} key={label} type="button" role="tab"
            aria-selected={tab === label} aria-controls="wiki-orphans-list" tabIndex={tab === label ? 0 : -1}
            className={cn("flex-1 border-b-2 py-1.5 text-xs font-medium focus-visible:outline-sky-400",
              tab === label ? "border-sky-400 text-zinc-100" : "border-transparent text-zinc-400 hover:text-zinc-200")}
            onClick={() => setTab(label)}
            onKeyDown={event => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const next = label === "Notes" ? "Files" : "Notes";
              setTab(next);
              document.getElementById("wiki-orphans-" + next.toLowerCase())?.focus();
            }}>{label}</button>
        ))}
      </div>
      <div key={tab} id="wiki-orphans-list" role="tabpanel" aria-labelledby={"wiki-orphans-" + tab.toLowerCase()}
        className="min-h-0 flex-1 overflow-auto p-2">
        {tab === "Files" ? <OrphanFiles notes={notes} files={files} onOpen={onOpen} /> : rows.length ? rows.map((note, index) => (
          <button id={"wiki-orphan-" + index} key={note.path} type="button" title={note.path}
            className="group flex w-full items-center justify-between gap-2 px-1 py-1 text-left text-xs text-sky-300"
            onClick={() => onOpen(note.absolute)}>
            <span className="min-w-0 break-words group-hover:underline">{note.title}</span>
            <OrphanWordCount text={note.text} exclude={excludeReferences} />
          </button>
        )) : <p id="wiki-orphans-empty" className="text-xs text-zinc-500">No orphan notes.</p>}
      </div>
    </div>
  );
}

function OrphanWordCount({ text, exclude }: { text: string; exclude: boolean }) {
  const count = useMemo(() => selectionStats(text, exclude).words, [text, exclude]);
  return <span className="shrink-0 text-[10px] text-zinc-400 tabular-nums">{count.toLocaleString()} {count === 1 ? "word" : "words"}</span>;
}

export function TrashView({ items, onRestore }: { items: { name: string; path: string }[]; onRestore: (path: string) => void }) {
  return (
    <div id="wiki-trash-view" className="min-h-0 flex-1 overflow-auto p-2">
      {items.map((item, index) => (
        <div id={"wiki-trash-" + index} key={item.path} className="flex items-center justify-between gap-2 py-1">
          <span id={"wiki-trash-name-" + index} className="truncate text-xs text-zinc-300">{item.name}</span>
          <button id={"wiki-trash-restore-" + index} type="button" className="text-[11px] text-sky-300 hover:underline" onClick={() => onRestore(item.path)}>Restore</button>
        </div>
      ))}
      {!items.length && <p id="wiki-trash-empty" className="text-xs text-zinc-500">Trash is empty.</p>}
    </div>
  );
}

export function RecoveryView({ root, relative, enabled, savedAt, savedText, dirty, saving, onRestore }: {
  root: string;
  relative: string;
  enabled: boolean;
  savedAt?: number;
  savedText?: string;
  dirty: boolean;
  saving: boolean;
  onRestore: (text: string) => Promise<boolean>;
}) {
  const [items, setItems] = useState<NoteSnapshot[] | null>(null);
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    if (!relative) return;
    let live = true;
    void listNoteSnapshots(root, relative).then(next => {
      if (!live) return;
      setItems(next);
      setSelected(path => next.some(item => item.path === path) ? path : "");
    }).catch(reason => {
      if (live) setError("Could not load snapshots. " + String(reason));
    });
    return () => { live = false; };
  }, [root, relative, savedAt, refresh]);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    void readVaultText(root, selected).then(text => {
      if (live) setPreview(text);
    }).catch(reason => {
      if (live) setError("Could not read this snapshot. " + String(reason));
    });
    return () => { live = false; };
  }, [root, selected, refresh]);

  async function restore(text: string) {
    setRestoring(true);
    try {
      if (await onRestore(text)) {
        setSelected("");
        setRestored(true);
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      setRestoring(false);
    }
  }

  const action = "rounded px-2 py-1 font-medium text-sky-300 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-50";
  return (
    <div id="wiki-recovery-view" className="min-h-0 flex-1 overflow-auto p-2 text-xs text-zinc-400">
      {!relative ? (
        <p id="wiki-recovery-no-note" className="p-1">Open a Markdown note to see its snapshots.</p>
      ) : (
        <>
          <p id="wiki-recovery-file" className="px-1 py-1 font-medium wrap-anywhere text-zinc-200">{relative}</p>
          {!enabled && <p id="wiki-recovery-disabled" className="p-1">New snapshots are off in Settings → Recovery.</p>}
          {error && (
            <div id="wiki-recovery-error" role="alert" className="p-1 wrap-anywhere text-red-400">
              {error}
              <button id="wiki-recovery-retry" type="button" className={action} onClick={() => { setError(""); setPreview(null); setRefresh(value => value + 1); }}>Retry</button>
            </div>
          )}
          {restored && <p id="wiki-recovery-success" role="status" className="p-1">Snapshot restored and saved.</p>}
          {!items && !error && <p id="wiki-recovery-loading" role="status" className="p-1">Loading snapshots…</p>}
          {items?.length === 0 && enabled && <p id="wiki-recovery-empty" className="p-1">No snapshots yet. Save a change to keep the previous version here.</p>}
          {items?.map((item, index) => {
            const id = "wiki-recovery-" + index;
            const expanded = selected === item.path;
            return (
              <div id={id} key={item.path} className="border-b border-zinc-800 py-1">
                <button id={id + "-toggle"} type="button" aria-expanded={expanded} disabled={restoring}
                  className={cn("w-full rounded px-1 py-1.5 text-left text-zinc-300 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-sky-400", expanded && "bg-zinc-800 text-zinc-100")}
                  onClick={() => {
                    setPreview(null);
                    setError("");
                    setRestored(false);
                    setSelected(expanded ? "" : item.path);
                  }}>
                  <span id={id + "-date"} className="block">{new Date(item.stamp).toLocaleString()}</span>
                  <span id={id + "-action"} className="text-[11px] text-zinc-400">{expanded ? "Hide preview" : "Preview"}</span>
                </button>
                {expanded && !error && (preview === null ? (
                  <p id={id + "-loading"} role="status" className="p-1">Loading preview…</p>
                ) : (
                  <>
                    <pre id={id + "-preview"} tabIndex={0} className="my-1 max-h-64 overflow-auto rounded bg-zinc-950 p-2 font-sans whitespace-pre-wrap wrap-anywhere text-zinc-300">{preview || "Empty note"}</pre>
                    {dirty && !saving && <p id={id + "-dirty"} className="p-1">Save your edits before restoring.</p>}
                    <button id={"wiki-recovery-restore-" + index} type="button" className={action}
                      disabled={dirty || saving || restoring || preview === savedText} onClick={() => void restore(preview)}>
                      {restoring ? "Restoring…" : preview === savedText ? "Matches saved note" : "Restore snapshot"}
                    </button>
                  </>
                ))}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

export function BacklinksView({ notes, path, onOpen, onLinkMention }: { notes: VaultNote[]; path: string; onOpen: Open; onLinkMention?: (note: VaultNote) => void }) {
  const linked = backlinks(notes, path);
  const mentions = unlinkedMentions(notes, path);
  return (
    <div id="wiki-backlinks-view" className="min-h-0 flex-1 overflow-auto p-2">
      <p id="wiki-backlinks-linked-label" className="px-1 pb-1 text-[11px] text-zinc-500">Linked mentions</p>
      {linked.map((note, index) => (
        <button id={"wiki-backlink-" + index} key={note.path} type="button" className="block w-full px-1 py-1 text-left text-xs text-sky-300 hover:underline" onClick={() => onOpen(note.absolute)}>{note.title}</button>
      ))}
      {!linked.length && <p id="wiki-backlinks-empty" className="px-1 text-xs text-zinc-500">No notes link here yet.</p>}
      <p id="wiki-backlinks-unlinked-label" className="mt-3 px-1 pb-1 text-[11px] text-zinc-500">Unlinked mentions</p>
      {mentions.map((note, index) => (
        <div id={"wiki-unlinked-row-" + index} key={note.path} className="flex items-center gap-2 px-1 py-1">
          <button id={"wiki-unlinked-" + index} type="button" className="min-w-0 flex-1 truncate text-left text-xs text-zinc-300 hover:underline" onClick={() => onOpen(note.absolute)}>{note.title}</button>
          {onLinkMention && <button id={"wiki-unlinked-link-" + index} type="button" className="text-[11px] text-sky-300 hover:underline" onClick={() => onLinkMention(note)}>Link</button>}
        </div>
      ))}
      {!mentions.length && <p id="wiki-unlinked-empty" className="px-1 text-xs text-zinc-500">No unlinked mentions.</p>}
    </div>
  );
}

export function OutgoingLinksView({ notes, path, onOpen }: { notes: VaultNote[]; path: string; onOpen: Open }) {
  const links = outgoing(notes, path);
  return (
    <div id="wiki-outgoing-view" className="min-h-0 flex-1 overflow-auto p-2">
      {links.map((note, index) => (
        <button id={"wiki-outgoing-" + index} key={note.path} type="button" className="block w-full px-1 py-1 text-left text-xs text-sky-300 hover:underline" onClick={() => onOpen(note.absolute)}>{note.title}</button>
      ))}
      {!links.length && <p id="wiki-outgoing-empty" className="text-xs text-zinc-500">This note has no outgoing wiki links.</p>}
    </div>
  );
}

export function OutlineView({ note, onHeading }: { note: VaultNote | null; onHeading: (line: number, text: string) => void }) {
  return (
    <div id="wiki-outline-view" className="min-h-0 flex-1 overflow-auto p-2">
      {note?.headings.map((heading, index) => (
        <button id={"wiki-outline-" + index} key={heading.line} type="button" className="flex w-full items-center gap-2 px-1 py-1 text-left text-xs text-zinc-300 hover:bg-zinc-800" style={{ paddingLeft: 4 + heading.level * 8 }} onClick={() => onHeading(heading.line, heading.text)}>
          <span id={"wiki-outline-title-" + index} className="flex-1 truncate">{heading.text}</span>
          <span id={"wiki-outline-level-" + index} className="shrink-0 text-[10px] text-zinc-400">H{heading.level}</span>
        </button>
      ))}
      {!note?.headings.length && <p id="wiki-outline-empty" className="text-xs text-zinc-500">No headings in this note.</p>}
    </div>
  );
}
