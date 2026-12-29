import { getCurrentWindow } from "@tauri-apps/api/window";
import { AppWindow, Command, Copy, Minus, Search, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { newWindow } from "@/lib/git-client";
import { wikiShortcutLabel } from "@/lib/wiki-shortcuts";
import type { PaletteMode } from "./Wiki/CommandPalette";

type Props = {
  desktop: boolean;
  vault?: string;
  shortcuts?: Record<string, string>;
  onPalette?: (mode: PaletteMode) => void;
};

const focus = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-500";
const action = "flex h-[28px] min-w-0 items-center gap-[8px] rounded-md border border-zinc-800 bg-zinc-900 px-[9px] text-zinc-400 enabled:hover:border-zinc-700 enabled:hover:text-zinc-200 disabled:opacity-50 " + focus;
const keycap = "shrink-0 rounded border border-zinc-700 px-[4px] font-sans text-[10px] leading-[16px]";
const caption = "flex h-full w-[44px] items-center justify-center text-zinc-400 " + focus;
const neutral = caption + " enabled:hover:bg-zinc-800 enabled:hover:text-zinc-100";

export function WindowBar({ desktop, vault, shortcuts = {}, onPalette }: Props) {
  const [maximized, setMaximized] = useState(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const search = vault ? "Search " + vault : "Search recent vaults";
  const searchKey = wikiShortcutLabel("quick-switcher", shortcuts, true);
  const commandKey = wikiShortcutLabel("command-palette", shortcuts, true);
  const resize = maximized ? "Restore" : "Maximize";

  useEffect(() => {
    if (!desktop) return;
    const host = getCurrentWindow();
    let active = true;
    const sync = () => void host.isMaximized().then(value => {
      if (active) setMaximized(value);
    }).catch(reason => setError(String(reason)));
    sync();
    const stop = host.onResized(sync);
    return () => {
      active = false;
      void stop.then(unlisten => unlisten());
    };
  }, [desktop]);

  async function run(operation: () => Promise<void>) {
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(String(reason));
    }
  }

  return <>
    <header id="window-bar" data-tauri-drag-region
      className="grid h-[40px] shrink-0 grid-cols-[1fr_min(400px,calc(100%_-_368px))_1fr] items-center border-b border-zinc-800 bg-chrome select-none">
      <div className="pointer-events-none flex min-w-0 items-center gap-[8px] pl-[12px]">
        <img src="/icon.png" alt="" className="size-[20px]" />
        <span className="text-[12px] font-medium text-zinc-300">ce-wiki</span>
      </div>
      <div id="window-bar-center" className="flex min-w-0 items-center gap-[4px]" data-tauri-drag-region>
        <button id="window-bar-search" type="button" aria-label={search} aria-haspopup="dialog"
          title={searchKey ? search + " (" + searchKey + ")" : search}
          disabled={!onPalette} onClick={() => onPalette?.("files")} className={action + " @container flex-1"}>
          <Search size={14} className="shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate text-left text-[12px]">{search}</span>
          {searchKey && <kbd className={keycap + " hidden @[180px]:block"}>{searchKey}</kbd>}
        </button>
        <button id="window-bar-commands" type="button" aria-label="Command palette" aria-haspopup="dialog"
          title={commandKey ? "Command palette (" + commandKey + ")" : "Command palette"}
          disabled={!onPalette} onClick={() => onPalette?.("commands")} className={action}>
          <Command size={14} aria-hidden="true" />
          {commandKey && <kbd className={keycap + " hidden md:block"}>{commandKey}</kbd>}
        </button>
      </div>
      <div className="flex h-full items-center justify-self-end">
        <button id="window-bar-new-window" type="button" title="New window" aria-label="New window"
          disabled={!desktop || creating} onClick={() => {
            setCreating(true);
            void run(newWindow).finally(() => setCreating(false));
          }} className={"mr-[4px] flex h-[28px] w-[36px] items-center justify-center rounded-md text-zinc-400 enabled:hover:bg-zinc-800 enabled:hover:text-zinc-100 disabled:opacity-50 " + focus}>
          <AppWindow size={16} aria-hidden="true" />
        </button>
        <button id="window-bar-minimize" type="button" aria-label="Minimize" title="Minimize" disabled={!desktop}
          className={neutral} onClick={() => void run(() => getCurrentWindow().minimize())}>
          <Minus size={14} aria-hidden="true" />
        </button>
        <button id="window-bar-maximize" type="button" aria-label={resize} title={resize} disabled={!desktop}
          className={neutral} onClick={() => void run(() => getCurrentWindow().toggleMaximize())}>
          {maximized ? <Copy size={12} aria-hidden="true" /> : <Square size={12} aria-hidden="true" />}
        </button>
        <button id="window-bar-close" type="button" aria-label="Close" title="Close" disabled={!desktop}
          className={caption + " enabled:hover:bg-red-600 enabled:hover:text-white"}
          onClick={() => void run(() => getCurrentWindow().close())}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </header>
    {error && <div role="alert" className="flex justify-between bg-red-950 p-2 text-sm text-red-200">
      {error}<button type="button" onClick={() => setError("")}>Dismiss</button>
    </div>}
  </>;
}
