export type WikiNavEntry = {
  paneId: string;
  path: string;
  heading?: string;
  scrollTop?: number;
};

export type WikiNav = {
  stack: WikiNavEntry[];
  index: number;
};

export function emptyNav(): WikiNav {
  return { stack: [], index: -1 };
}

export function pushNav(nav: WikiNav, entry: WikiNavEntry, fromScrollTop?: number) {
  const current = nav.stack[nav.index];
  if (current && current.paneId === entry.paneId && current.path === entry.path &&
      (!entry.heading || entry.heading === current.heading)) return nav;
  const stack = nav.stack.slice(0, nav.index + 1);
  if (current && fromScrollTop !== undefined) stack[nav.index] = { ...current, scrollTop: fromScrollTop };
  stack.push(entry);
  return { stack, index: stack.length - 1 };
}

export function rewriteNavPaths(nav: WikiNav, nextPath: (path: string) => string | null): WikiNav {
  const stack: WikiNavEntry[] = [];
  let index = -1;
  nav.stack.forEach((entry, position) => {
    const path = nextPath(entry.path);
    if (path === null) return;
    if (position <= nav.index) index = stack.length;
    stack.push({ ...entry, path });
  });
  return { stack, index };
}

export function moveNav(nav: WikiNav, delta: number) {
  const index = nav.index + delta;
  if (index < 0 || index >= nav.stack.length) return null;
  return { nav: { ...nav, index }, entry: nav.stack[index] };
}

export function bindWikiTabScroll(strip: HTMLElement | null) {
  if (!strip) return;
  const wheel = (event: WheelEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || strip.scrollWidth <= strip.clientWidth) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
    event.preventDefault();
    strip.scrollLeft += event.deltaY * unit;
  };
  strip.addEventListener("wheel", wheel, { passive: false });
  return () => strip.removeEventListener("wheel", wheel);
}

// A nested view such as the graph owns navigation before the editor's capture handler.
const mouseNavRoots = new WeakSet<EventTarget>();

export function bindWikiMouseNav(editor: HTMLElement, navigate: (delta: -1 | 1) => void) {
  mouseNavRoots.add(editor);
  function ownsNavigation(event: Event) {
    return event.composedPath().find(target => mouseNavRoots.has(target)) === editor;
  }

  function sideButton(event: MouseEvent) {
    if ((event.button !== 3 && event.button !== 4) || !ownsNavigation(event)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "mousedown") navigate(event.button === 3 ? -1 : 1);
  }

  let lastTilt = -Infinity;
  let direction = 0;
  function wheel(event: WheelEvent) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (!event.deltaX || event.deltaY || !ownsNavigation(event)) return;
    const delta = event.deltaX < 0 ? -1 : 1;
    // Pixel wheels can emit a burst per click. Leave small trackpad movements alone.
    const repeat = event.deltaMode === 0 && delta === direction && event.timeStamp - lastTilt < 120;
    if (!repeat && event.deltaMode === 0 && Math.abs(event.deltaX) < 40) return;
    event.preventDefault();
    event.stopPropagation();
    lastTilt = event.timeStamp;
    direction = delta;
    if (!repeat) navigate(delta);
  }

  // Capture before Monaco and the webview consume wheel and history actions.
  const options = { capture: true, passive: false };
  editor.addEventListener("wheel", wheel, options);
  editor.addEventListener("mousedown", sideButton, options);
  editor.addEventListener("mouseup", sideButton, options);
  return () => {
    mouseNavRoots.delete(editor);
    editor.removeEventListener("wheel", wheel, options);
    editor.removeEventListener("mousedown", sideButton, options);
    editor.removeEventListener("mouseup", sideButton, options);
  };
}
