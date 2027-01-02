import { Loader2 } from "lucide-react";
import { createPortal } from "react-dom";
import { fileName, type MoveProgress } from "../../../lib/paths";

export type MovingItem = { path: string; index: number; total: number; progress?: MoveProgress };

export function MoveProgressDialog({ id, item }: { id: string; item: MovingItem }) {
  const { path, index, total, progress } = item;
  const scan = typeof progress === "object" ? progress : null;
  const status = progress === "refreshing" ? "Refreshing files…"
    : progress === "renaming" ? "Renaming and updating references…"
    : scan ? "Finding references…" : "Preparing move…";
  // Each item has two steps, scanning notes and committing the rename with its link edits.
  const steps = progress === "refreshing" ? 2 : progress === "renaming" ? 1
    : scan?.notes ? scan.checked / scan.notes : 0;
  const percent = (index * 2 + steps) / (total * 2) * 100;

  return createPortal(
    <div id={id} role="dialog" aria-labelledby={id + "-title"}
      className="pointer-events-none fixed right-4 bottom-4 z-50 w-88 max-w-[calc(100vw-2rem)] rounded-lg border border-zinc-700 bg-zinc-900 p-4 text-sm text-zinc-100 shadow-xl">
      <div className="flex items-center gap-2">
        <Loader2 size={15} aria-hidden="true" className="shrink-0 text-sky-400 motion-safe:animate-spin" />
        <h2 id={id + "-title"} className="flex-1 text-base font-semibold">Moving Items ({total})</h2>
        <span className="text-zinc-400 tabular-nums">{index + 1} of {total}</span>
      </div>
      <p className="mt-2 truncate text-zinc-300">{fileName(path)}</p>
      <div role="progressbar" aria-labelledby={id + "-title"} aria-valuenow={Math.floor(percent)}
        className="my-2 h-1.5 overflow-hidden rounded-full bg-zinc-700">
        <div className="h-full rounded-full bg-sky-400" style={{ width: percent + "%" }} />
      </div>
      <div className="flex items-center justify-between gap-2 text-zinc-400">
        <span role="status">{status}</span>
        {scan && <span className="tabular-nums">{scan.checked} / {scan.notes} {scan.notes === 1 ? "note" : "notes"}</span>}
      </div>
    </div>,
    document.body,
  );
}
