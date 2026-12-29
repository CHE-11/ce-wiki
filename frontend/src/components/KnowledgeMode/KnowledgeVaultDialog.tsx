import { FolderOpen, FolderPlus } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { vaultName } from "@/lib/knowledge-recent";

type Props = {
  opening: boolean;
  error: string;
  onClearError: () => void;
  recent: string[];
  onOpen: (newName?: string) => Promise<void>;
  onRecent: (path: string) => Promise<void>;
};

const action = "inline-flex h-[42px] items-center justify-center gap-2 rounded-md px-4 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-teal-500 disabled:opacity-50";
const primary = cn(action, "bg-teal-600 text-white enabled:hover:bg-teal-700");
const secondary = cn(action, "border border-zinc-700 text-zinc-200 enabled:hover:bg-zinc-800");

export function KnowledgeVaultDialog({ opening, error, onClearError, recent, onOpen, onRecent }: Props) {
  const panel = useRef<HTMLElement>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();
  const invalid = /[\\/:*?"<>|\x00-\x1f]|\.$/u.test(trimmed) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(trimmed);

  useLayoutEffect(() => {
    if (!opening && !busy) panel.current?.querySelector<HTMLElement>(creating ? "input" : "button")?.focus();
  }, [opening, creating, busy]);

  async function pick(request: () => Promise<void>) {
    if (opening || busy) return;
    onClearError();
    setBusy(true);
    try {
      await request();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="knowledge-vault-dialog" ref={panel} aria-labelledby="knowledge-vault-title"
      className="flex min-h-0 flex-1 overflow-y-auto p-5"
      style={{ background: "radial-gradient(ellipse at 50% 18%, rgb(20 184 166 / 0.09), transparent 58%)" }}>
      <div className="m-auto w-full max-w-[450px] text-zinc-100">
        <div className="mb-7 flex items-center gap-3">
          <img src="/icon.png" width="52" height="52" alt="" />
          <h1 className="text-[30px] font-semibold tracking-tight">ce-wiki</h1>
        </div>
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-xl shadow-black/10">
          <h2 id="knowledge-vault-title" className="text-[20px] font-semibold tracking-tight">{creating ? "Create a vault" : "Select a vault"}</h2>
          {opening ? (
            <p id="knowledge-vault-opening" role="status" className="mt-2 text-sm text-zinc-400">Opening vault…</p>
          ) : creating ? (
            <form id="knowledge-vault-create-form" className="mt-4" onSubmit={event => {
              event.preventDefault();
              if (trimmed && !invalid) void pick(() => onOpen(trimmed));
            }}>
              <label id="knowledge-vault-name-label" htmlFor="knowledge-vault-name" className="block text-[13px] text-zinc-300">Vault name</label>
              <input
                id="knowledge-vault-name"
                className="mt-2 h-[40px] w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 text-[14px] outline-none focus:border-teal-500"
                value={name}
                onChange={event => setName(event.target.value)}
                aria-invalid={invalid}
                aria-describedby="knowledge-vault-name-hint"
                disabled={busy}
                spellCheck={false}
                required
              />
              <p id="knowledge-vault-name-hint" className="mt-2 text-[13px] text-zinc-400">
                {invalid ? "Enter a valid folder name without a path or reserved characters." : "Choose where to create the new vault folder."}
              </p>
              <div id="knowledge-vault-create-actions" className="mt-4 flex flex-wrap justify-end gap-2">
                <button id="knowledge-vault-back" type="button" className={secondary} disabled={busy} onClick={() => { onClearError(); setCreating(false); }}>Back</button>
                <button id="knowledge-vault-location" type="submit" className={primary} disabled={!trimmed || invalid || busy}>Choose location…</button>
              </div>
            </form>
          ) : (
            <>
              <p id="knowledge-vault-description" className="mt-2 text-[14px] leading-relaxed text-zinc-400">A vault is a folder of Markdown notes on your computer. Open an existing folder or start a new one.</p>
              <div id="knowledge-vault-actions" className="mt-6 grid gap-3 sm:grid-cols-2">
                <button id="knowledge-vault-open" type="button" className={primary} disabled={busy} onClick={() => void pick(() => onOpen())}>
                  <FolderOpen id="knowledge-vault-open-icon" size={15} aria-hidden="true" />Open vault
                </button>
                <button id="knowledge-vault-create" type="button" className={secondary} disabled={busy} onClick={() => { onClearError(); setCreating(true); }}>
                  <FolderPlus id="knowledge-vault-create-icon" size={15} aria-hidden="true" />Create vault
                </button>
              </div>
              {recent.length > 0 && (
                <div id="knowledge-vault-recent" role="group" aria-labelledby="knowledge-vault-recent-title" className="mt-5 border-t border-zinc-800 pt-4">
                  <h3 id="knowledge-vault-recent-title" className="mb-1 text-xs font-medium text-zinc-400">Recent vaults</h3>
                  {recent.map((path, index) => (
                    <button
                      id={"knowledge-vault-recent-" + index}
                      key={path}
                      type="button"
                      title={path}
                      disabled={busy}
                      className="group -mx-2 flex w-[calc(100%+1rem)] flex-col rounded px-2 py-1.5 text-left text-xs enabled:hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-teal-500 disabled:opacity-50"
                      onClick={() => void pick(() => onRecent(path))}
                    >
                      <span id={"knowledge-vault-recent-name-" + index} className="max-w-full truncate">{vaultName(path)}</span>
                      <span id={"knowledge-vault-recent-path-" + index} className="max-w-full truncate text-zinc-400 group-focus-visible:wrap-anywhere group-focus-visible:whitespace-normal">{path}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {!opening && error && <p id="knowledge-vault-error" role="alert" className="mt-3 text-[13px] wrap-anywhere text-red-300">{error}</p>}
        </section>
      </div>
    </main>
  );
}
