import { useState } from "react";
import { Dialog } from "../Dialogs/Dialog";
import { DataviewIconSelect } from "./DataviewIcons";

export function CreateDataviewPanelDialog({ onClose, onCreate }: {
  onClose: () => void;
  onCreate: (name: string, icon: string) => void;
}) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("Table");

  return (
    <Dialog id="wiki-create-dataview-panel" title="Create Panel from Dataview" open onClose={onClose}
      panelClassName="max-w-sm [@media(min-height:400px)]:overflow-visible"
      bodyClassName="[@media(min-height:400px)]:overflow-visible">
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        if (name.trim()) onCreate(name.trim(), icon);
      }}>
        <label className="block text-xs text-zinc-400">
          Panel Name
          <input id="wiki-panel-name" autoFocus required maxLength={80} className="mt-1 h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-sm text-zinc-100 outline-none focus:border-sky-500"
            value={name} onChange={event => setName(event.target.value)} />
        </label>
        <DataviewIconSelect value={icon} onChange={setIcon} />
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" className="rounded px-3 py-1.5 text-zinc-300 hover:bg-zinc-800" onClick={onClose}>Cancel</button>
          <button id="wiki-panel-create" type="submit" disabled={!name.trim()}
            className="rounded bg-sky-600 px-3 py-1.5 text-white hover:bg-sky-500 disabled:opacity-50">Create Panel</button>
        </div>
      </form>
    </Dialog>
  );
}
