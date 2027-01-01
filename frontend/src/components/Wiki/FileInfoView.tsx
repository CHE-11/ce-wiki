import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { FileText, Link2, TextSelect } from "lucide-react";
import { fileName, relativeTo } from "@/lib/paths";
import { noteSelectionVersion, watchNoteSelection, wikiEditor } from "@/lib/wiki-editors";
import { fileStats, selectionStats } from "@/lib/wiki-file-info";
import { slashPath } from "@/lib/wiki-links";
import type { NoteDocument } from "./NoteEditor";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
const relativeFormat = new Intl.RelativeTimeFormat();
const units = [
  ["year", 365 * 86400], ["month", 30 * 86400],
  ["day", 86400], ["hour", 3600], ["minute", 60],
] as const;

function Timestamp({ value, now }: { value?: number | null; now: number }) {
  if (!value) return <>Unavailable</>;
  const seconds = (value - now) / 1000;
  const unit = units.find(([, length]) => Math.abs(seconds) >= length);
  return (
    <time dateTime={new Date(value).toISOString()} title={new Date(value).toLocaleString()}>
      {dateFormat.format(value)}
      <span className="block text-[11px] text-zinc-400">
        {unit ? relativeFormat.format(Math.trunc(seconds / unit[1]), unit[0]) : "Just now"}
      </span>
    </time>
  );
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col-reverse gap-0.5">
      <dt className="text-[11px] text-zinc-400">{label}</dt>
      <dd className="text-[15px] leading-[19px] font-semibold text-zinc-100">{children}</dd>
    </div>
  );
}

function Frequency({ label, entries, references = false }: {
  label: string;
  entries: [string, number][];
  references?: boolean;
}) {
  const [limit, setLimit] = useState(50);
  const peak = entries[0]?.[1] ?? 0;
  return (
    <section className="border-t border-zinc-800 py-3">
      <h3 className="mb-2 flex items-center justify-between gap-2 font-medium text-zinc-200">
        {label}
        <span className="text-[11px] font-normal text-zinc-400">{entries.length.toLocaleString()}</span>
      </h3>
      {!entries.length ? (
        <p className="text-zinc-400">{references ? "No links or files mentioned" : "No words yet"}</p>
      ) : (
        <div tabIndex={0} role="region" aria-label={label}
          className="max-h-[128px] overflow-auto rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-400">
          <ul className="space-y-[2px]">
            {entries.slice(0, limit).map(([name, count]) => (
              <li key={name} className="relative flex items-center gap-2 rounded px-2 py-[4px] hover:bg-zinc-800/60">
                {references ? (
                  /^https?:\/\//i.test(name)
                    ? <Link2 size={13} aria-hidden className="shrink-0 text-sky-400" />
                    : <FileText size={13} aria-hidden className="shrink-0 text-zinc-400" />
                ) : peak > 1 && (
                  <span aria-hidden className="absolute inset-y-0 left-0 rounded bg-sky-400/10"
                    style={{ width: (count / peak) * 100 + "%" }} />
                )}
                <span className="relative min-w-0 flex-1">{name}</span>
                <span className="relative shrink-0 font-medium text-zinc-200">{count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
          {entries.length > limit && (
            <button type="button" onClick={() => setLimit(value => value + 50)}
              className="w-full rounded py-1.5 text-sky-400 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-400">
              Show more
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function SelectionCounts({ paneId, doc, exclude }: { paneId: string; doc: NoteDocument; exclude: boolean }) {
  useSyncExternalStore(watchNoteSelection, noteSelectionVersion);
  const [reading, setReading] = useState("");
  useEffect(() => {
    function update() {
      const selection = window.getSelection();
      const preview = document.getElementById("wiki-preview-" + paneId);
      setReading(selection && preview?.contains(selection.anchorNode) && preview.contains(selection.focusNode)
        ? selection.toString() : "");
    }
    update();
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, [paneId]);
  const editor = wikiEditor(paneId, doc.path);
  const range = editor?.selection();
  const text = reading && !editor?.focused() ? reading : range ? doc.draft.slice(range.start, range.end) : "";
  const selected = selectionStats(text, exclude);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-3 text-[11px] text-zinc-400">
      <span className="mr-auto flex items-center gap-1.5"><TextSelect size={13} aria-hidden />Selection</span>
      <span><strong className="font-medium text-zinc-200">{selected.words.toLocaleString()}</strong> {selected.words === 1 ? "word" : "words"}</span>
      <span><strong className="font-medium text-zinc-200">{selected.characters.toLocaleString()}</strong> {selected.characters === 1 ? "character" : "characters"}</span>
    </div>
  );
}

function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 ** 2).toFixed(1) + " MB";
}

export function FileInfoView({ doc, paneId, root, excludeReferences }: {
  doc?: NoteDocument;
  paneId: string;
  root: string;
  excludeReferences: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const text = doc && !doc.file.binary && !doc.file.tooLarge ? doc.draft : null;
  const stats = useMemo(() => text === null ? null : fileStats(text, excludeReferences), [text, excludeReferences]);
  if (!doc) return <p className="px-3 py-2 text-xs text-zinc-500">Open a file to see its information.</p>;
  const path = slashPath((root && relativeTo(root, doc.path)) || doc.path);
  const folder = path.slice(0, path.lastIndexOf("/") + 1) || "Vault root";
  const size = <span title={doc.file.size + " bytes on disk"}>{formatSize(doc.file.size)}</span>;
  return (
    <div id="wiki-file-info-view" className="@container min-h-0 flex-1 overflow-auto px-3.5 py-4 text-[12px] leading-[16px] text-zinc-300 tabular-nums select-text [overflow-wrap:anywhere]">
      <header className="flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sky-400/10 text-sky-400">
          <FileText size={17} strokeWidth={1.7} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[13px] leading-5 font-semibold text-zinc-100">{fileName(path)}</h2>
          <p className="text-[11px] text-zinc-400">{folder}</p>
        </div>
      </header>
      <dl className="mt-4 grid gap-x-2 gap-y-1 @[200px]:grid-cols-[auto_1fr] @[200px]:gap-y-2 [&>dt]:text-zinc-400 [&>dd]:text-zinc-200 @[200px]:[&>dd]:text-right">
        <dt>Modified</dt>
        <dd><Timestamp value={doc.file.mtimeMs} now={now} /></dd>
        <dt>Created</dt>
        <dd><Timestamp value={doc.file.createdMs} now={now} /></dd>
        {!stats && <><dt>File size</dt><dd>{size}</dd></>}
      </dl>
      {stats && <>
        <dl className="mt-4 grid grid-cols-2 gap-x-1 gap-y-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-1.5 @[170px]:p-3 @[236px]:grid-cols-3">
          <Metric label="Words">{stats.words.toLocaleString()}</Metric>
          <Metric label="Characters">{stats.characters.toLocaleString()}</Metric>
          <Metric label="Est. pages"><span title="300 words per page">{stats.pages}</span></Metric>
          <Metric label="Sentences">{stats.sentences.toLocaleString()}</Metric>
          <Metric label="Paragraphs">{stats.paragraphs.toLocaleString()}</Metric>
          <Metric label="File size">{size}</Metric>
        </dl>
        <SelectionCounts paneId={paneId} doc={doc} exclude={excludeReferences} />
        <Frequency label="Word frequency" entries={stats.frequency} />
        <Frequency label="URLs and files" entries={stats.mentions} references />
        {excludeReferences && <p className="border-t border-zinc-800 pt-3 text-[11px] text-zinc-400">Word counts exclude URLs and files. Change this in Settings → Editor.</p>}
      </>}
    </div>
  );
}
