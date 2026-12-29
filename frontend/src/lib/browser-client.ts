import { invoke } from "@tauri-apps/api/core";
import type { BrowserSurfaceBounds as BrowserBounds } from "../../../types/git";

type Page = {
  opened?: Promise<void>;
  applied?: BrowserBounds;
  pending?: BrowserBounds;
  moving?: Promise<void>;
};
const pages = new Map<string, Page>();

export function browserOpen(label: string, url: string, bounds: BrowserBounds) {
  const page: Page = pages.get(label) ?? {};
  if (page.opened) return page.opened;
  pages.set(label, page);
  page.opened = invoke<void>("browser_open", { label, url, ...bounds }).then(() => {
    page.applied = bounds;
  }, error => {
    if (pages.get(label) === page) pages.delete(label);
    throw error;
  });
  return page.opened;
}

// Native layout runs on a blocking thread pool. Serialize changes per page
// and replace superseded positions while an earlier request is in flight.
export function browserLayout(label: string, bounds: BrowserBounds) {
  const page = pages.get(label);
  if (!page?.opened) return Promise.resolve();
  page.pending = bounds;
  if (!page.moving) {
    page.moving = page.opened.then(async () => {
      while (page.pending && pages.get(label) === page) {
        const next: BrowserBounds = page.pending;
        page.pending = undefined;
        const last = page.applied;
        if (JSON.stringify(last) === JSON.stringify(next)) continue;
        try {
          await invoke<void>("browser_surface_layout", { label, ...next });
          page.applied = next;
        } catch (error) {
          page.applied = undefined;
          throw error;
        }
      }
    }).finally(() => {
      page.moving = undefined;
      const pending = page.pending;
      if (pending && pages.get(label) === page) return browserLayout(label, pending);
    });
  }
  return page.moving;
}

export function browserReload(label: string) {
  return invoke<void>("browser_reload", { label });
}

export function browserClose(label: string) {
  pages.delete(label);
  return invoke<void>("browser_close", { label });
}

export function browserOpenExternal(url: string) {
  return invoke<void>("browser_open_external", { url });
}
