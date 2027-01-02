import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { runDataviewQuery } from "@/lib/wiki-dataview";
import type { DataviewPanelSpec } from "@/lib/wiki-vault";
import { Dialog } from "../Dialogs/Dialog";
import { dataviewIcon, DataviewIconSelect } from "./DataviewIcons";

type SavePanel = (name: string, icon: string, query: string) => void;

export function DataviewPanelTitle({ id, panel, onSave }: {
  id: string;
  panel: DataviewPanelSpec;
  onSave: SavePanel;
}) {
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const Icon = dataviewIcon(panel.icon);
  function close() {
    setEditing(false);
    button.current?.focus();
  }
  return (
    <>
      <button ref={button} id={id + "-edit"} type="button" aria-haspopup="dialog"
        aria-label={`Edit ${panel.name} panel name, icon, and query`} title="Edit panel name, icon, and query"
        className="mr-auto flex min-w-0 items-center gap-2 rounded py-1 hover:text-zinc-100 focus-visible:outline focus-visible:outline-sky-400"
        onClick={() => setEditing(true)}>
        <Icon className="shrink-0" size={14} aria-hidden="true" />
        <span id={id + "-text"} className="truncate">{panel.name}</span>
        <Pencil className="shrink-0" size={12} aria-hidden="true" />
      </button>
      {editing && <DataviewPanelDialog panel={panel} onClose={close}
        onSave={(name, icon, query) => { onSave(name, icon, query); close(); }} />}
    </>
  );
}

type DialogProps = {
  onClose: () => void;
  onSave: SavePanel;
} & ({ panel: DataviewPanelSpec; initialQuery?: never } | { panel?: never; initialQuery: string });

export function DataviewPanelDialog({ panel, initialQuery, onClose, onSave }: DialogProps) {
  const [name, setName] = useState(panel?.name ?? "");
  const [icon, setIcon] = useState(panel?.icon ?? "Table");
  const [query, setQuery] = useState(panel ? panel.query : initialQuery);
  const queryError = panel ? runDataviewQuery(query, []).error : undefined;
  const canSave = !!name.trim() && !queryError;

  return (
    <Dialog id={panel ? "wiki-edit-dataview-panel" : "wiki-create-dataview-panel"}
      title={panel ? "Edit Dataview Panel" : "Create Panel from Dataview"} open onClose={onClose}
      panelClassName={panel ? "max-w-lg" : "max-w-sm [@media(min-height:400px)]:overflow-visible"}
      bodyClassName={panel ? undefined : "[@media(min-height:400px)]:overflow-visible"}>
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        if (canSave) onSave(name.trim(), icon, query);
      }}>
        <label className="block text-xs text-zinc-400">
          Panel Name
          <input id="wiki-panel-name" autoFocus required maxLength={80} className="mt-1 h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-sm text-zinc-100 outline-none focus:border-sky-500"
            value={name} onChange={event => setName(event.target.value)} />
        </label>
        <DataviewIconSelect value={icon} onChange={setIcon} />
        {panel && (
          <div>
            <label htmlFor="wiki-panel-query" className="block text-xs text-zinc-400">Dataview query</label>
            <textarea id="wiki-panel-query" required spellCheck={false} value={query}
              onChange={event => setQuery(event.target.value)}
              aria-invalid={!!queryError} aria-describedby={queryError ? "wiki-panel-query-error" : undefined}
              className="mt-1 block h-32 min-h-20 w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 p-2 font-mono text-xs text-zinc-100 outline-none focus:border-sky-500" />
            {queryError && <p id="wiki-panel-query-error" role="alert" className="mt-1 text-xs break-words text-amber-300">{queryError}</p>}
          </div>
        )}
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" className="rounded px-3 py-1.5 text-zinc-300 hover:bg-zinc-800" onClick={onClose}>Cancel</button>
          <button id={panel ? "wiki-panel-save" : "wiki-panel-create"} type="submit" disabled={!canSave}
            className="rounded bg-sky-600 px-3 py-1.5 text-white hover:bg-sky-500 disabled:opacity-50">
            {panel ? "Save changes" : "Create Panel"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
