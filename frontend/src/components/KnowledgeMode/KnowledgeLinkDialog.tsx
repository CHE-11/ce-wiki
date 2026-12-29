import { ExternalLink, RotateCw, X } from "lucide-react";
import { createContext, useLayoutEffect, useRef, useState } from "react";
import { browserLabel, newBrowserKey } from "@/lib/browser-address";
import { browserClose, browserLayout, browserOpen, browserOpenExternal, browserReload } from "@/lib/browser-client";

export const OpenKnowledgeLink = createContext<(url: string) => Promise<void>>(browserOpenExternal);

export function KnowledgeLinkDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [label] = useState(() => browserLabel(newBrowserKey()));
  const [error, setError] = useState("");
  const fail = (reason: unknown) => setError(String(reason));

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const page = surface.current!;
    function bounds() {
      const { x, y, width, height } = page.getBoundingClientRect();
      return { x, y, width, height };
    }
    let closed = false;
    const observer = new ResizeObserver(() => {
      void browserLayout(label, bounds()).catch(fail);
    });
    const ready = browserOpen(label, url, bounds());
    void ready.then(() => { if (!closed) observer.observe(page); }).catch(fail);
    return () => {
      closed = true;
      observer.disconnect();
      node.close();
      void ready.then(() => browserClose(label)).catch(() => undefined);
    };
  }, [url, label]);

  return (
    <dialog id="knowledge-link-dialog" ref={dialog} aria-labelledby="knowledge-link-title"
      onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto h-[90vh] w-[94vw] max-w-7xl overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-100 backdrop:bg-black/60">
      <div className="flex h-full flex-col">
        <header className="flex h-10 shrink-0 items-center gap-4 px-3">
          <h2 id="knowledge-link-title" className="flex-1 truncate text-sm" title={url}>{url}</h2>
          <button aria-label="Reload" onClick={() => void browserReload(label).catch(fail)}><RotateCw size={15} /></button>
          <button aria-label="Open in default browser" onClick={() => void browserOpenExternal(url).catch(fail)}><ExternalLink size={15} /></button>
          <button aria-label="Close web page" onClick={onClose}><X size={16} /></button>
        </header>
        {error && <p role="alert" className="p-3 text-sm text-red-300">{error}</p>}
        <div ref={surface} className="flex-1" />
      </div>
    </dialog>
  );
}
