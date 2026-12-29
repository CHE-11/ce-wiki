import { useEffect, useRef, useState } from "react";
import { Dialog } from "../Dialogs/Dialog";

type Props = {
  open: boolean;
  title: string;
  label: string;
  value?: string;
  selectEnd?: number;
  confirmLabel?: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
};

export function PromptDialog({ open, title, label, value = "", selectEnd, confirmLabel = "Save", onSubmit, onClose }: Props) {
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setDraft(value);
    const timer = window.setTimeout(() => {
      input.current?.focus();
      if (selectEnd !== undefined) input.current?.setSelectionRange(0, selectEnd > 0 ? selectEnd : value.length);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, value, selectEnd]);
  function submit() {
    if (draft.trim()) onSubmit(draft.trim());
  }
  return (
    <Dialog id="wiki-prompt-dialog" title={title} open={open} onClose={onClose} onEnter={submit}>
      <label id="wiki-prompt-label" htmlFor="wiki-prompt-input" className="mb-1 block text-xs text-zinc-400">{label}</label>
      <input
        id="wiki-prompt-input"
        ref={input}
        value={draft}
        spellCheck={false}
        className="h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-sm text-zinc-100 outline-none focus:border-sky-500"
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.repeat || event.nativeEvent.isComposing) return;
          event.preventDefault();
          submit();
        }}
      />
      <div id="wiki-prompt-actions" className="mt-3 flex justify-end gap-2">
        <button id="wiki-prompt-cancel" type="button" className="rounded px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800" onClick={onClose}>Cancel</button>
        <button id="wiki-prompt-save" type="button" className="rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-100 hover:bg-zinc-700" onClick={submit}>{confirmLabel}</button>
      </div>
    </Dialog>
  );
}

export function ChoiceDialog({ open, title, items, onPick, onClose }: {
  open: boolean;
  title: string;
  items: { id: string; label: string; detail?: string }[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog id="wiki-choice-dialog" title={title} open={open} onClose={onClose}>
      <div id="wiki-choice-list" className="flex max-h-72 flex-col overflow-auto">
        {items.map((item, index) => (
          <button id={"wiki-choice-" + index} key={item.id} type="button" className="flex items-center justify-between rounded px-2 py-1.5 text-left text-sm text-zinc-200 hover:bg-zinc-800" onClick={() => onPick(item.id)}>
            <span id={"wiki-choice-label-" + index}>{item.label}</span>
            {item.detail && <span id={"wiki-choice-detail-" + index} className="text-[11px] text-zinc-500">{item.detail}</span>}
          </button>
        ))}
        {!items.length && <p id="wiki-choice-empty" className="px-2 py-2 text-xs text-zinc-500">Nothing to choose yet.</p>}
      </div>
    </Dialog>
  );
}
