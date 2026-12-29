import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";

export const devFeedbackEnabled = import.meta.env.DEV;

type Workspace = {
  root: string | null;
  vaultOpened: boolean;
  activeNote: string | null;
  graphActive: boolean;
  openPaths: string[];
  unsaved: string[];
  panels: { left: string | null; right: string | null };
  dialogs: Record<string, string | boolean | null>;
};

let workspace: Workspace | null = null;

export function setDevWorkspace(value: Workspace | null) {
  workspace = value;
}

// Inspect the live DOM only on request. Never read editor contents or form values.
function collectUi() {
  const nodes = [];
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      const el = node as Element;
      if (el.matches("head, [hidden], .hidden, .monaco-editor, [contenteditable=true]")) return NodeFilter.FILTER_REJECT;
      return el.id ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  for (let el = walker.nextNode() as HTMLElement | null; el && nodes.length < 400; el = walker.nextNode() as HTMLElement | null) {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const label = el.getAttribute("aria-label") || el.getAttribute("title");
    const text = label || (el.matches("input, textarea, select") ? "" :
      Array.from(el.childNodes, node => node.nodeType === Node.TEXT_NODE ? node.textContent : "").join(" "));
    nodes.push({
      id: el.id.slice(0, 256),
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute("role"),
      text: text.replace(/\s+/g, " ").trim().slice(0, 120),
      disabled: el.matches(":disabled, [aria-disabled=true]"),
    });
  }
  return nodes;
}

export function installDevFeedback() {
  const view = getCurrentWebview();
  const lines: { at: string; level: string; message: string }[] = [];
  function record(level: string, ...values: unknown[]) {
    const message = values.map(value => value instanceof Error ? value.message :
      typeof value === "object" ? "[object]" : String(value)).join(" ")
      .replace(/(bearer\s+|(?:password|api[_-]?key|token|secret)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1[redacted]")
      .slice(0, 1000);
    lines.push({ at: new Date().toISOString(), level, message });
    if (lines.length > 80) lines.shift();
  }

  const { warn, error } = console;
  console.warn = (...args) => { record("warn", ...args); warn(...args); };
  console.error = (...args) => { record("error", ...args); error(...args); };
  const onError = (event: ErrorEvent) => record("error", event.message);
  const onRejection = (event: PromiseRejectionEvent) => record("unhandledrejection", event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  const stop = view.listen("dev-feedback-request", async () => {
    const snapshot = {
      ready: workspace !== null,
      updatedAt: new Date().toISOString(),
      title: document.title,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      workspace: workspace && {
        ...workspace,
        openPaths: workspace.openPaths.slice(0, 100),
        unsaved: workspace.unsaved.slice(0, 100),
      },
      ui: collectUi(),
      console: lines,
    };
    await invoke("dev_feedback_push", { snapshot }).catch(reason => error("Debug feedback failed", reason));
  });
  import.meta.hot?.dispose(() => {
    void stop.then(unlisten => unlisten());
    console.warn = warn;
    console.error = error;
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  });
}
