import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { previewBlocks } from "./markdown-preview-selection";
import type { NoteFileDrop } from "./path-drag";

export type NoteDropHandler = (files: string[] | File[], x: number, y: number, target: Element) => void;

/** Keep embeds outside rendered markup. A drop in whitespace goes before the next block. */
export function previewDropOffset(root: HTMLElement, text: string, target: Element, y: number) {
  const block = target.closest<HTMLElement>("[data-md-start]")
    ?? previewBlocks(root).find(item => item.getBoundingClientRect().top >= y);
  if (!block) return text.length;
  const rect = block.getBoundingClientRect();
  const after = y >= rect.top + rect.height / 2;
  const offset = Number(block.closest<HTMLElement>("[data-offset]")?.dataset.offset ?? 0);
  const line = offset + Number(after ? block.dataset.mdEnd : block.dataset.mdStart);
  let start = 0;
  for (let i = 1; i < line; i++) {
    const end = text.indexOf("\n", start);
    if (end < 0) return text.length;
    start = end + 1;
  }
  if (!after) return start;
  const end = text.indexOf("\n", start);
  return end < 0 ? text.length : text[end - 1] === "\r" ? end - 1 : end;
}

/** The Files panel sends pointer drops. Windows desktop files arrive through the webview. */
export function bindNoteDrop(body: HTMLElement, insert: NoteDropHandler) {
  let disposed = false;
  function drop({ paths, x, y }: NoteFileDrop) {
    const target = document.elementFromPoint(x, y);
    if (target && body.contains(target)) insert(paths, x, y, target);
  }
  function fromExplorer(event: Event) {
    drop((event as CustomEvent<NoteFileDrop>).detail);
  }
  function browserDrop(event: DragEvent) {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    body.toggleAttribute("data-file-over", event.type === "dragover");
    if (event.type === "drop" && event.target instanceof Element) {
      insert(Array.from(event.dataTransfer.files), event.clientX, event.clientY, event.target);
    }
  }
  function leave(event: DragEvent) {
    if (!(event.relatedTarget instanceof Node && body.contains(event.relatedTarget))) body.removeAttribute("data-file-over");
  }
  function enableBrowserDrops() {
    if (disposed) return;
    body.addEventListener("dragover", browserDrop, true);
    body.addEventListener("drop", browserDrop, true);
    body.addEventListener("dragleave", leave, true);
  }
  body.addEventListener("ce-wiki-drop-files", fromExplorer);
  const stop = isTauri() ? getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (disposed) return;
    if (payload.type === "leave") {
      body.removeAttribute("data-file-over");
      return;
    }
    const scale = window.devicePixelRatio || 1;
    const x = payload.position.x / scale;
    const y = payload.position.y / scale;
    body.toggleAttribute("data-file-over", payload.type !== "drop" && body.contains(document.elementFromPoint(x, y)));
    if (payload.type === "drop") drop({ paths: payload.paths, x, y });
  }).catch(enableBrowserDrops) : null;
  if (!stop) enableBrowserDrops();
  return () => {
    disposed = true;
    body.removeAttribute("data-file-over");
    body.removeEventListener("ce-wiki-drop-files", fromExplorer);
    body.removeEventListener("dragover", browserDrop, true);
    body.removeEventListener("drop", browserDrop, true);
    body.removeEventListener("dragleave", leave, true);
    void stop?.then(unlisten => unlisten?.()).catch(() => undefined);
  };
}
