import { Check, ChevronDown, Folder, FolderSearch } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { isHiddenVaultPath, slashPath } from "@/lib/wiki-links";
import { vaultMentionSearch } from "@/lib/wiki-path-search";
import { statPath } from "@/lib/workbench-client";

type Props = {
  id: string;
  vaultPath: string;
  value: string;
  attachments: boolean;
  describedBy: string;
  className: string;
  onChange: (path: string) => void;
};

type Results = { paths: string[]; custom?: string; message?: string };

async function searchFolders(root: string, query: string, attachments: boolean): Promise<Results> {
  const path = slashPath(query.trim()).replace(/\/+/g, "/");
  const typed = path.replace(/\/+$/, "");
  if (path.startsWith("/") || /[:*?"<>|]/.test(path) || typed.split("/").some(part => part === "." || part === "..") || isHiddenVaultPath(typed.toLowerCase())) {
    return { paths: [], message: "Enter a folder path inside this vault." };
  }
  const allowed = (name: string) => !attachments || !/[#\[\]]/.test(name);
  if (!allowed(typed)) return { paths: [], message: "Attachment folders cannot contain # or brackets." };

  const hits = await vaultMentionSearch(root, path, "folders", 50, []);
  const paths = hits.map(hit => hit.path).filter(name => !isHiddenVaultPath(name.toLowerCase()) && allowed(name));
  if (typed && !paths.some(name => name.toLowerCase() === typed.toLowerCase())) {
    const stat = await statPath(root, typed);
    if (!stat.exists) return { paths, custom: typed };
    if (stat.folder) paths.unshift(typed);
    else if (!paths.length) return { paths, message: "That path is a file. Choose a folder." };
  }
  return { paths };
}

export function VaultFolderCombobox({ id, vaultPath, value, attachments, describedBy, className, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const open = position !== null;
  const options = results?.paths.slice() ?? [];
  if (results?.custom) options.push(results.custom);
  const index = highlight ?? (draft ? 0 : options.indexOf(value));
  const activeId = options[index] ? id + "-option-" + index : undefined;

  function place() {
    const rect = input.current!.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    const above = below < 240 && rect.top > below;
    setPosition({
      left: rect.left, width: rect.width, maxHeight: Math.min(240, (above ? rect.top : below) - 12),
      ...(above ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
    });
  }

  function close() {
    setPosition(null);
    setDraft(null);
    setResults(null);
    setHighlight(null);
  }

  function choose(path: string) {
    if (path !== value) onChange(path);
    close();
  }

  useEffect(() => {
    if (!open) return;
    let current = true;
    const timer = window.setTimeout(() => {
      searchFolders(vaultPath, draft ?? "", attachments).then(
        next => { if (current) setResults(next); },
        () => { if (current) setResults({ paths: [], message: "Couldn’t search folders. Try again." }); },
      );
    }, draft ? 120 : 0);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, vaultPath, draft, attachments]);

  useLayoutEffect(() => {
    if (!open) return;
    const scroller = input.current?.closest("#wiki-settings-results");
    function reposition() {
      const bounds = scroller?.getBoundingClientRect();
      const rect = input.current?.getBoundingClientRect();
      if (!rect || (bounds && (rect.bottom <= bounds.top || rect.top >= bounds.bottom))) close();
      else place();
    }
    scroller?.addEventListener("scroll", reposition);
    window.addEventListener("resize", place);
    return () => {
      scroller?.removeEventListener("scroll", reposition);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  return (
    <div className="relative">
      <FolderSearch size={14} aria-hidden="true" className="pointer-events-none absolute top-2 left-2.5 text-zinc-400" />
      <input
        id={id}
        ref={input}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id + "-list" : undefined}
        aria-activedescendant={activeId}
        aria-describedby={describedBy}
        disabled={!vaultPath}
        spellCheck={false}
        autoComplete="off"
        placeholder="Search vault folders"
        className={cn(className, "w-full pr-7 pl-8")}
        value={draft ?? value}
        title={value}
        onFocus={event => { event.currentTarget.select(); place(); }}
        onClick={event => {
          if (!open) {
            event.currentTarget.select();
            place();
          }
        }}
        onBlur={close}
        onChange={event => {
          setDraft(event.target.value);
          setResults(null);
          setHighlight(null);
          if (!open) place();
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
          if (!arrow && !(open && (event.key === "Escape" || event.key === "Enter"))) return;
          event.preventDefault();
          event.stopPropagation();
          if (!open) place();
          else if (event.key === "Escape") close();
          else if (event.key === "Enter") {
            if (options[index]) choose(options[index]);
            else if (!draft) close();
          } else if (options.length) {
            const step = event.key === "ArrowDown" ? 1 : -1;
            const start = index < 0 && step < 0 ? 0 : index;
            setHighlight((start + step + options.length) % options.length);
          }
        }}
      />
      <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute top-2 right-2 text-zinc-400" />
      {position && (
        <div style={position} className="fixed z-50 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-950 py-1 shadow-xl"
          onMouseDown={event => event.preventDefault()}>
          <ul id={id + "-list"} role="listbox" aria-label="Vault folders">
            {options.map((path, i) => (
              <li key={path} id={id + "-option-" + i} role="option" aria-selected={path === value}
                onClick={() => choose(path)}
                className={cn("flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-sm",
                  i === index ? "bg-sky-500/20 text-sky-100" : "text-zinc-300 hover:bg-zinc-800")}>
                <Folder size={14} aria-hidden="true" className="shrink-0 text-sky-300" />
                <span className="min-w-0 flex-1 wrap-anywhere">{path === results?.custom ? "Use " + path : path}</span>
                {path === value && <Check size={14} aria-hidden="true" className="shrink-0 text-sky-300" />}
              </li>
            ))}
          </ul>
          {!options.length && <p role="status" className="px-2.5 py-2 text-xs text-zinc-400">
            {results ? results.message ?? "No folders found. Type a folder path." : "Searching folders…"}
          </p>}
        </div>
      )}
    </div>
  );
}
