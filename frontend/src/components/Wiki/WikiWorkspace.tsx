import { Activity, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { browserAddress } from "@/lib/browser-address";
import { openAppLink } from "@/lib/open-link";
import { Eye, EyeOff, FilePlus2, Search, Command, X } from "lucide-react";
import { confirm, open as openFolder } from "@tauri-apps/plugin-dialog";
import { type MoveOpenFiles, fileName, joinPath, movedPaths, projectKey, relativeTo, removedPaths } from "@/lib/paths";
import { pickedFolderPath } from "@/lib/tree";
import { flushWorkspaceState } from "@/lib/workspace-state";
import { acquireProjectWatch } from "@/lib/project-watch";
import { createFolder, deleteProjectPath, foldersPresent, indexedFiles, indexProject, renameProjectPath } from "@/lib/workbench-client";
import { readRecentVaults, rememberVault, vaultName } from "@/lib/recent-vaults";
import { openChange, revealChange, revealInExplorer, vaultRunMark } from "@/lib/git-client";
import { ExplorerHeaderButton, ExplorerPanel } from "../Panels/ExplorerPanel/ExplorerPanel";
import { Splitter } from "../Splitter";
import { panes, positions, resize, type Layout } from "@/lib/chat-panes";
import { isShortcutCapture } from "@/lib/commands";
import { wikiCommand, wikiChatKey, wikiShortcutAction, wikiShortcutLabel } from "@/lib/wiki-shortcuts";
import { WindowBar } from "../WindowBar";
import { cn } from "@/lib/cn";
import { attachmentInsertion } from "@/lib/wiki-images";
import { wikiEditor, lineAt, onlyOccurrence, type NoteRange } from "@/lib/wiki-editors";
import { editingChat } from "@/lib/stores/wiki-ai";
import { useSettings } from "@/lib/stores/settings";
import {
  activateInLayout,
  applyWikiTabDrop,
  closeInLayout,
  closeTabsInLayout,
  GRAPH_TAB,
  layoutPaths,
  openGraphInLayout,
  openInLayout,
  keepLiveLayout,
  paneById,
  rewriteLayoutPaths,
  splitLayout,
} from "@/lib/wiki-layout";
import {
  setWikiTabDropHandler,
  useWikiBodyZone,
  useWikiTabDrag,
  type WikiTabDrag,
} from "@/lib/wiki-tab-drag";
import { scaleByZoom, useFontZoom, useZoomLevel } from "@/lib/zoom";
import { wikiFonts, wikiSidebarMetrics } from "./settings";
import type { TabDropZone } from "@/lib/tab-drag";
import {
  createUniqueVaultNote,
  createVaultNote,
  ensureVault,
  listTemplates,
  listTrash,
  loadSavedQueries,
  moveNoteToTrash,
  readVaultText,
  restoreTrashNote,
  rewriteVaultTag,
  prepareAttachments,
  saveSavedQueries,
  saveVaultSettings,
  saveVaultWorkspace,
  saveWithRecovery,
  writeVaultNote,
  type SavedQuery,
} from "@/lib/wiki-vault-io";
import {
  addDataviewPanel,
  closeWikiRailSide,
  wikiSideOf,
  DEFAULT_VAULT_SETTINGS,
  DEFAULT_VAULT_WORKSPACE,
  WIKI_RAIL_VERSION,
  moveWikiRailItem,
  openWikiRailPanel,
  parseVaultSettings,
  toggleWikiRailPanel,
  type WikiPanelView,
  type WikiRailBand,
  type WikiRailEntry,
  type WikiRailItem,
  type WikiRailSide,
  type WikiRailState,
  type NoteView,
  type VaultSettings,
  type VaultWorkspace,
} from "@/lib/wiki-vault";
import { otherVaultFiles, type VaultNote } from "@/lib/wiki-index";
import type { WikiPath } from "@/lib/wiki-mentions";
import { aliasIndex, isVaultNote, linkUnlinkedMention, noteTitle, parseFrontmatter, resolveWikiLink, safeNoteFileName, slashPath, wikiLinkAt } from "@/lib/wiki-links";
import { bindWikiMouseNav, emptyNav, moveNav, pushNav, rewriteNavPaths, type WikiNav } from "@/lib/wiki-nav";
import { applyTemplate, uniqueNoteName } from "@/lib/wiki-templates";
import { extractSelection, formatMarkdownTable, mergeNotes, rewriteTag, splitNoteByHeadings, wikiTargetFor } from "@/lib/wiki-refactor";
import type { planVaultMove } from "@/lib/wiki-move";
import {
  confirmWikiClose,
  NoteEditor,
  WorkspaceTabs,
  isNoteDirty,
  loadNoteDocument,
  saveNoteDocument,
  type NoteDocument,
} from "./NoteEditor";
import { VaultFiles } from "./VaultFiles";
import { wikiFiles } from "@/lib/wiki-completion";
import { devFeedbackEnabled, setDevWorkspace } from "@/lib/dev-feedback-client";
import { CommandPalette, type PaletteMode, type PaletteItem } from "./CommandPalette";
import { SettingsDialog } from "./SettingsDialog";
import { VaultDialog } from "./VaultDialog";
import { LinkDialog, OpenWikiLink } from "./LinkDialog";
import { NoteLinkSettings } from "./NoteLink";
import { HoverPreview, noteHover, tagHover, type HoverTarget } from "./HoverPreview";
import { ChoiceDialog, PromptDialog } from "./PromptDialog";
import { NoteProperties } from "./NoteProperties";
import { ChatPanel, type WikiAsk } from "./ChatPanel";
import { FileInfoView } from "./FileInfoView";
import { ActivityRail, RailDragGhost, wikiRailMeta } from "./ActivityRail";
import { DataviewPanelTitle } from "./DataviewPanelDialog";
import { useVault } from "./useVault";
import {
  BacklinksView,
  BrokenLinksView,
  DataviewPanel,
  DataviewPanelResults,
  GraphView,
  OrphansView,
  OutlineView,
  OutgoingLinksView,
  RecoveryView,
  SearchView,
  TagsView,
  TrashView,
} from "./SideViews";

type Props = {
  desktop?: boolean;
  restoreLastVault?: boolean;
  confirmChange: React.Ref<() => Promise<boolean>>;
  visible: boolean;
  root?: string | null;
  files?: string[];
  fileNonce?: number;
  palette: PaletteMode | null;
  setPalette: (mode: PaletteMode | null) => void;
  onRootChange: (root: string | undefined) => void;
};

type WikiPrompt = { title: string; label: string; value: string } & (
  | { kind: "rename"; path: string }
  | { kind: "tag-from" | "tag-to" | "extract" | "merge" }
);

const ZONE_FRAME: Record<TabDropZone, string> = {
  left: "inset-y-2 left-2 w-[46%]",
  right: "inset-y-2 right-2 w-[46%]",
  up: "inset-x-2 top-2 h-[46%]",
  down: "inset-x-2 bottom-2 h-[46%]",
  center: "inset-[16%]",
};

const ZONE_LABEL: Record<TabDropZone, string> = {
  left: "Split left",
  right: "Split right",
  up: "Split up",
  down: "Split down",
  center: "Open here",
};

function defaultRails(): WikiRailState {
  return {
    dataviewPanels: [],
    hidden: [],
    left: {
      open: DEFAULT_VAULT_WORKSPACE.leftOpen,
      active: DEFAULT_VAULT_WORKSPACE.leftView === "vault" ? "files" : DEFAULT_VAULT_WORKSPACE.leftView,
      order: [...DEFAULT_VAULT_WORKSPACE.leftOrder],
      topCount: DEFAULT_VAULT_WORKSPACE.leftTopCount,
      centerCount: DEFAULT_VAULT_WORKSPACE.leftCenterCount,
    },
    right: {
      open: DEFAULT_VAULT_WORKSPACE.rightPanelOpen,
      active: DEFAULT_VAULT_WORKSPACE.rightPanelView,
      order: [...DEFAULT_VAULT_WORKSPACE.rightOrder],
      topCount: DEFAULT_VAULT_WORKSPACE.rightTopCount,
      centerCount: DEFAULT_VAULT_WORKSPACE.rightCenterCount,
    },
  };
}

function WikiZoomKeys() {
  useFontZoom();
  return null;
}

function TabDropOverlay({ paneId }: { paneId: string }) {
  const zone = useWikiBodyZone(paneId);
  if (!zone) return null;
  return (
    <div id={"wiki-drop-" + paneId} className="pointer-events-none absolute inset-0 z-20">
      <div id={"wiki-drop-frame-" + paneId} className={cn("editor-drop-zone absolute flex items-center justify-center", ZONE_FRAME[zone])}>
        <span id={"wiki-drop-label-" + paneId} className="rounded bg-zinc-950/80 px-2 py-1 text-[11px] font-medium text-sky-100">
          {ZONE_LABEL[zone]}
        </span>
      </div>
    </div>
  );
}

function TabDragGhost() {
  const drag = useWikiTabDrag();
  if (!drag) return null;
  return (
    <div
      id="wiki-tab-drag-ghost"
      className="pointer-events-none fixed z-50 flex max-w-56 items-center rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 shadow-lg"
      style={{ left: drag.x + 10, top: drag.y + 14 }}
    >
      <span id="wiki-tab-drag-ghost-title" className="truncate">{drag.title}</span>
    </div>
  );
}

/** Recent vaults to offer in the vault picker and the command palette. */
const RECENT_SHOWN = 5;

function previewScroller(paneId: string) {
  const id = "wiki-preview-" + paneId;
  return document.getElementById(id + "-live") ?? document.getElementById(id);
}

export function WikiWorkspace({ desktop = true, restoreLastVault = true, confirmChange, visible, root, files, fileNonce, palette, setPalette, onRootChange }: Props) {
  const [sidebar, setSidebar] = useState(DEFAULT_VAULT_WORKSPACE.sidebar);
  const [rightPanelWidth, setRightPanelWidth] = useState(DEFAULT_VAULT_WORKSPACE.rightPanelWidth);
  const [rails, setRails] = useState<WikiRailState>(defaultRails);
  const [folderReveal, setFolderReveal] = useState<{ path: string; nonce: number; expand: true } | null>(null);
  const previousProvider = useRef(DEFAULT_VAULT_WORKSPACE.chatAgent);
  const [chatModel, setChatModel] = useState(DEFAULT_VAULT_WORKSPACE.chatModel);
  const [chatSession, setChatSession] = useState(DEFAULT_VAULT_WORKSPACE.chatSession);
  const [chatAsk, setChatAsk] = useState<WikiAsk | null>(null);
  const [pendingAsk, setPendingAsk] = useState<string | WikiPath[] | null>(null);
  const [docs, setDocs] = useState<NoteDocument[]>([]);
  const [layout, setLayout] = useState<Layout>(DEFAULT_VAULT_WORKSPACE.layout);
  const [focusedPane, setFocusedPane] = useState(DEFAULT_VAULT_WORKSPACE.focusedPane);
  const [views, setViews] = useState<Record<string, NoteView>>({});
  const zoom = useZoomLevel();
  const [settings, setSettings] = useState<VaultSettings>(DEFAULT_VAULT_SETTINGS);
  const [error, setError] = useState("");
  const [recentVaults, setRecentVaults] = useState(() => desktop ? readRecentVaults() : []);
  const [restoring, setRestoring] = useState(restoreLastVault && !root && recentVaults.length > 0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  useEffect(() => { setLinkUrl(null); }, [root, visible]);
  const openExternalLink = useCallback(async (href: string) => {
    const url = /^https?:\/\//i.test(href) && browserAddress(href);
    if (!url) throw new Error("Invalid or unsupported web link.");
    if (settings.externalLinkTarget === "modal") setLinkUrl(url);
    else await openAppLink(url, "default");
  }, [settings.externalLinkTarget]);
  const editorPane = useRef<HTMLElement>(null);
  const [hover, setHover] = useState<HoverTarget | null>(null);
  const [nav, setNav] = useState<WikiNav>(emptyNav);
  const [savedQueries, setSavedQueries] = useState<SavedQuery[]>([]);
  const [trashItems, setTrashItems] = useState<{ name: string; path: string }[]>([]);
  const [prompt, setPrompt] = useState<WikiPrompt | null>(null);
  const [tagFrom, setTagFrom] = useState("");
  const [templates, setTemplates] = useState<{ name: string; path: string }[]>([]);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [graphLocal, setGraphLocal] = useState(false);
  const docsRef = useRef(docs);
  const layoutRef = useRef(layout);
  const settingsRef = useRef(settings);
  const focusedRef = useRef(focusedPane);
  const closeSelection = useRef<() => void>(null);
  const confirmingDelete = useRef(false);
  const viewsRef = useRef(views);
  const navRef = useRef(nav);
  const location = nav.stack[nav.index];
  const vaultReady = useRef(false);
  const [openedRoot, setOpenedRoot] = useState<string | null>(null);
  const vaultOpened = !!root && openedRoot === root;
  const active = visible && vaultOpened;
  const settingsWrites = useRef({ mtime: null as number | null, pending: Promise.resolve() });
  const workspaceWrites = useRef({ mtime: null as number | null, pending: Promise.resolve() });
  const flushLayout = useRef<(() => void) | null>(null);
  const autoSaveTimers = useRef(new Map<string, number>());
  const queuedSaves = useRef(new Set<string>());
  const pendingAttachments = useRef(new Set<string>());
  const opened = useRef(0);
  const fileChange = useRef({ running: false, revision: 0 });
  const skipNav = useRef(false);
  const extracting = useRef<{ range: NoteRange; draft: string } | null>(null);
  docsRef.current = docs;
  layoutRef.current = layout;
  settingsRef.current = settings;
  focusedRef.current = focusedPane;
  viewsRef.current = views;
  navRef.current = nav;
  const { notes, notesRef, indexing, revision, refresh, savedNotes } = useVault({
    root,
    visible: vaultOpened,
    docs,
    hidden: () => [settingsRef.current.trashFolder],
    onError: setError,
    onChanged: paths => {
      if (paths) for (const path of paths) pendingAttachments.current.delete(slashPath(path));
      else pendingAttachments.current.clear();
      void refreshOpenFromDisk(paths);
    },
  });

  const currentPane = paneById(layout, focusedPane);
  const graphActive = currentPane.active === GRAPH_TAB;
  const currentPath = graphActive ? "" : currentPane.active;
  const current = docs.find(doc => doc.path === currentPath);
  const currentNote = notes.find(note => projectKey(note.absolute) === projectKey(currentPath)) ?? null;
  const graphNote = useRef("");
  useEffect(() => {
    if (currentNote) graphNote.current = currentNote.absolute;
  }, [currentNote]);
  const explorerRoot = root ?? "";
  const openPaths = useMemo(() => layoutPaths(layout).flatMap(path => relativeTo(explorerRoot, path) || []), [layout, explorerRoot]);
  const unsaved = useMemo(() => docs.flatMap(doc => {
    if (!isNoteDirty(doc)) return [];
    const relative = relativeTo(explorerRoot, doc.path);
    return relative ? [slashPath(relative)] : [];
  }), [docs, explorerRoot]);

  const trashShowing = (rails.left.open && rails.left.active === "trash") || (rails.right.open && rails.right.active === "trash");
  const filesShowing = (rails.left.open && rails.left.active === "files") || (rails.right.open && rails.right.active === "files");
  const chatShowing = (rails.left.open && rails.left.active === "chat") || (rails.right.open && rails.right.active === "chat");

  useEffect(() => {
    if (!filesShowing) setFolderReveal(null);
  }, [filesShowing]);

  useEffect(() => setFolderReveal(null), [root, currentPath]);

  useEffect(() => {
    if (!devFeedbackEnabled || !desktop || !visible) return;
    setDevWorkspace({
      root: root ?? null,
      vaultOpened,
      activeNote: vaultOpened && currentPath ? relativeTo(explorerRoot, currentPath) ?? null : null,
      graphActive: vaultOpened && graphActive,
      openPaths: vaultOpened ? openPaths : [],
      unsaved: vaultOpened ? unsaved : [],
      panels: {
        left: vaultOpened && rails.left.open ? rails.left.active ?? null : null,
        right: vaultOpened && rails.right.open ? rails.right.active ?? null : null,
      },
      dialogs: { settings: settingsOpen, link: !!linkUrl, palette: palette ?? null, prompt: prompt?.kind ?? null, template: templateOpen },
    });
    return () => setDevWorkspace(null);
  }, [desktop, visible, root, vaultOpened, currentPath, explorerRoot, graphActive, openPaths, unsaved, rails, settingsOpen, linkUrl, palette, prompt, templateOpen]);

  function openPanelView(view: WikiPanelView) {
    setRails(current => openWikiRailPanel(current, view));
  }

  function openGraph(local?: boolean, paneId = focusedRef.current) {
    const tree = layoutRef.current;
    const previous = paneById(tree, paneId).active;
    if (previous && previous !== GRAPH_TAB && settingsRef.current.autoSave === "onFocusChange") void save(previous);
    const target = openGraphInLayout(tree, paneId);
    if (local !== undefined) setGraphLocal(local);
    layoutRef.current = target.layout;
    setLayout(target.layout);
    setFocusedPane(target.paneId);
    recordNav(target.paneId, GRAPH_TAB);
  }

  function activateRailItem(item: WikiRailItem) {
    if (item === "graph") return openGraph();
    setRails(current => toggleWikiRailPanel(current, item));
  }

  function toggleRailIcon(item: WikiRailEntry) {
    setRails(current => ({
      ...current,
      hidden: current.hidden.includes(item) ? current.hidden.filter(id => id !== item) : [...current.hidden, item],
    }));
  }

  function moveRailItem(item: WikiRailItem, side: WikiRailSide, index?: number, band?: WikiRailBand) {
    setRails(current => moveWikiRailItem(current, item, side, index, band));
  }

  /** Tells a running AI edit which notes you changed yourself, so undoing it keeps them. */
  async function markYours(paths: string[]) {
    if (root && paths.length && editingChat(root)) await vaultRunMark(root, paths);
  }

  // Opens the last vault again when ce-wiki starts without a folder.
  useEffect(() => {
    if (!visible || root || !restoring) return;
    let currentCheck = true;
    const [last, ...older] = readRecentVaults();
    void (async () => {
      if (!last) return;
      const [found] = await foldersPresent([last]);
      if (!currentCheck) return;
      if (found) return onRootChange(last);
      setError("Could not find your last vault, " + last + ". Choose another folder.");
      const present = await foldersPresent(older);
      if (currentCheck) setRecentVaults(older.filter((_, index) => present[index]));
    })().catch(reason => {
      if (currentCheck) setError(String(reason));
    }).finally(() => {
      if (currentCheck) setRestoring(false);
    });
    return () => { currentCheck = false; };
  }, [visible, root, restoring]);

  useEffect(() => {
    if (!root) {
      setOpenedRoot(null);
      setDocs([]);
      vaultReady.current = false;
      return;
    }
    const watch = acquireProjectWatch(root);
    let currentWatch = true;
    vaultReady.current = false;
    setOpenedRoot(null);
    setRestoring(false);
    setError("");
    void watch.ready.then(async () => {
      if (!currentWatch) return;
      await indexProject(root);
      const vault = await ensureVault(root, useSettings.getState().settings?.tabStyle);
      if (!currentWatch) return;
      setSettings(vault.settings);
      settingsRef.current = vault.settings;
      settingsWrites.current = { mtime: vault.settingsMtime, pending: Promise.resolve() };
      workspaceWrites.current = { mtime: vault.workspaceMtime, pending: Promise.resolve() };
      setSidebar(vault.workspace.sidebar);
      setRightPanelWidth(vault.workspace.rightPanelWidth);
      setRails({
        dataviewPanels: vault.workspace.dataviewPanels,
        hidden: vault.workspace.hiddenRailItems,
        left: {
          open: vault.workspace.leftOpen,
          active: vault.workspace.leftView === "vault" ? "files" : vault.workspace.leftView,
          order: [...vault.workspace.leftOrder],
          topCount: vault.workspace.leftTopCount,
          centerCount: vault.workspace.leftCenterCount,
        },
        right: {
          open: vault.workspace.rightPanelOpen,
          active: vault.workspace.rightPanelView,
          order: [...vault.workspace.rightOrder],
          topCount: vault.workspace.rightTopCount,
          centerCount: vault.workspace.rightCenterCount,
        },
      });
      previousProvider.current = vault.workspace.chatAgent;
      setChatModel(vault.workspace.chatModel);
      setChatSession(vault.workspace.chatSession);
      setChatAsk(null);
      setPendingAsk(null);
      graphNote.current = layoutPaths(vault.workspace.layout).find(isVaultNote) ?? "";
      setGraphLocal(false);
      setLayout(vault.workspace.layout);
      setFocusedPane(vault.workspace.focusedPane);
      setViews(vault.workspace.views);
      const restored: NoteDocument[] = [];
      for (const path of layoutPaths(vault.workspace.layout)) {
        try { restored.push(await loadNoteDocument(path)); }
        catch { /* Skip notes that moved or were deleted since the last session. */ }
      }
      if (!currentWatch) return;
      setDocs(restored);
      const layout = keepLiveLayout(vault.workspace.layout, restored.map(doc => doc.path));
      layoutRef.current = layout;
      setLayout(layout);
      vaultReady.current = true;
      setOpenedRoot(root);
      setRecentVaults(rememberVault(root));
      setError("");
      const initial = paneById(layout, vault.workspace.focusedPane);
      setNav(initial.active ? pushNav(emptyNav(), { paneId: initial.id, path: initial.active }) : emptyNav());
      setSavedQueries(await loadSavedQueries(root));
      await refresh();
    }).catch(reason => {
      if (!currentWatch) return;
      if (!vaultReady.current) onRootChange(undefined);
      setError(String(reason));
    });
    return () => { currentWatch = false; watch.release(); };
  }, [root]);

  useEffect(() => {
    if (!root || !vaultOpened || !vaultReady.current) return;
    const writes = workspaceWrites.current;
    const persist = () => {
      flushLayout.current = null;
      window.clearTimeout(timer);
      const workspaceState: VaultWorkspace = {
        version: 1,
        sidebar,
        leftOpen: rails.left.open,
        leftView: rails.left.active ?? "files",
        railVersion: WIKI_RAIL_VERSION,
        dataviewPanels: rails.dataviewPanels,
        hiddenRailItems: rails.hidden,
        leftOrder: rails.left.order,
        leftTopCount: rails.left.topCount,
        leftCenterCount: rails.left.centerCount,
        rightOrder: rails.right.order,
        rightTopCount: rails.right.topCount,
        rightCenterCount: rails.right.centerCount,
        rightPanelOpen: rails.right.open,
        rightPanelView: rails.right.active,
        rightPanelWidth,
        focusedPane,
        layout,
        views,
        chatOpen: chatShowing,
        chatWidth: rightPanelWidth,
        chatAgent: previousProvider.current,
        chatModel,
        chatSession,
      };
      writes.pending = writes.pending.then(async () => {
        writes.mtime = (await saveVaultWorkspace(root, workspaceState, writes.mtime)).mtimeMs;
      }).catch(reason => {
        if (workspaceWrites.current === writes) setError(String(reason));
      });
    };
    const timer = window.setTimeout(persist, 400);
    flushLayout.current = persist;
    return () => {
      flushLayout.current = null;
      window.clearTimeout(timer);
    };
  }, [vaultOpened, root, sidebar, rightPanelWidth, rails, focusedPane, layout, views, chatShowing, chatModel, chatSession]);

  useEffect(() => {
    if (!active || !root || !trashShowing) return;
    void listTrash(root, settings.trashFolder).then(setTrashItems).catch(reason => setError(String(reason)));
  }, [active, root, trashShowing, settings.trashFolder, notes]);

  function recordNav(paneId: string, path: string, heading?: string) {
    if (skipNav.current || !path) return;
    const previous = navRef.current.stack[navRef.current.index];
    const scrollTop = previous && !previous.heading ? previewScroller(previous.paneId)?.scrollTop : undefined;
    setNav(current => pushNav(current, { paneId, path, heading }, scrollTop));
  }

  useLayoutEffect(() => {
    if (!active || location?.scrollTop === undefined || location.path !== currentPane.active) return;
    const scroller = previewScroller(currentPane.id);
    if (scroller) scroller.scrollTop = location.scrollTop;
  }, [location, currentPane.id, currentPane.active, active]);

  async function openLinked(path: string, paneId: string, heading?: string) {
    let targetPane = paneId;
    let tree = layoutRef.current;
    if (settingsRef.current.openLinksInNewPane && paneById(tree, paneId).active !== path) {
      tree = splitLayout(tree, paneId, "right");
      targetPane = panes(tree).find(pane => pane.id !== paneId)?.id ?? paneId;
      layoutRef.current = tree;
      setLayout(tree);
    }
    await open(path, tree, targetPane, heading);
  }

  async function open(path: string, tree = layoutRef.current, paneId = focusedRef.current, heading?: string) {
    const revision = fileChange.current.revision;
    if (fileChange.current.running) return setError("Wait for the file operation to finish.");
    const existing = docsRef.current.find(doc => projectKey(doc.path) === projectKey(path));
    try {
      const doc = existing ?? await loadNoteDocument(path);
      if (revision !== fileChange.current.revision) return;
      if (!existing) setDocs(currentDocs => currentDocs.some(item => projectKey(item.path) === projectKey(doc.path)) ? currentDocs : [...currentDocs, doc]);
      const base = tree === layoutRef.current ? layoutRef.current : tree;
      const found = activateInLayout(base, doc.path, paneId);
      const next = found?.layout ?? openInLayout(base, paneId, doc.path);
      layoutRef.current = next;
      setLayout(next);
      const nextPane = found?.paneId ?? paneById(next, paneId).id;
      setFocusedPane(nextPane);
      if (heading && (viewsRef.current[nextPane] ?? settingsRef.current.defaultView) === "source") {
        setViews(currentViews => ({ ...currentViews, [nextPane]: "live" }));
      }
      recordNav(nextPane, doc.path, heading);
      setError("");
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function openInNewPane(path: string) {
    const paneId = focusedRef.current;
    const tree = splitLayout(layoutRef.current, paneId, "right");
    const target = panes(tree).find(pane => pane.id !== paneId)?.id ?? paneId;
    layoutRef.current = tree;
    setLayout(tree);
    await open(path, tree, target);
  }

  async function goNav(delta: number) {
    if (skipNav.current) return;
    const moved = moveNav(navRef.current, delta);
    if (!moved) return;
    setNav(moved.nav);
    skipNav.current = true;
    try {
      if (moved.entry.path === GRAPH_TAB) openGraph(undefined, moved.entry.paneId);
      else await open(moved.entry.path, layoutRef.current, moved.entry.paneId, moved.entry.heading);
    } finally {
      skipNav.current = false;
    }
  }

  useEffect(() => {
    if (!active || !files?.length || fileNonce === opened.current) return;
    opened.current = fileNonce ?? 0;
    void (async () => {
      for (const path of files) await open(path);
    })();
  }, [active, files, fileNonce]);

  function cancelAutoSave(path: string) {
    const timer = autoSaveTimers.current.get(path);
    if (timer) window.clearTimeout(timer);
    autoSaveTimers.current.delete(path);
  }

  function scheduleAutoSave(path: string) {
    cancelAutoSave(path);
    if (settingsRef.current.autoSave !== "afterDelay") return;
    const doc = docsRef.current.find(item => item.path === path);
    if (!doc || !isNoteDirty(doc)) return;
    autoSaveTimers.current.set(path, window.setTimeout(() => {
      autoSaveTimers.current.delete(path);
      if (settingsRef.current.autoSave === "afterDelay") void save(path);
    }, Math.max(200, settingsRef.current.autoSaveDelay)));
  }

  function update(path: string, change: Partial<NoteDocument>) {
    const next = docsRef.current.map(doc => doc.path === path ? { ...doc, ...change } : doc);
    docsRef.current = next;
    setDocs(next);
    if (change.draft !== undefined) scheduleAutoSave(path);
  }

  async function save(path: string, restoredText?: string) {
    const doc = docsRef.current.find(item => item.path === path);
    if (!doc || (restoredText === undefined && !isNoteDirty(doc))) return false;
    if (doc.saving) {
      if (restoredText === undefined) queuedSaves.current.add(path);
      return false;
    }
    cancelAutoSave(path);
    update(path, { saving: true });
    try {
      const relative = root ? relativeTo(root, path) : null;
      if (relative) await markYours([slashPath(relative)]);
      const write = () => saveNoteDocument(restoredText === undefined ? doc : { ...doc, draft: restoredText });
      const { recoveryEnabled, recoveryLimit } = settingsRef.current;
      const saved = root && relative && isVaultNote(relative) && recoveryEnabled
        ? await saveWithRecovery(root, relative, doc.file.text, {
          limit: recoveryLimit, restoring: restoredText !== undefined, warn: setError,
        }, write)
        : await write();
      const latest = docsRef.current.find(item => item.path === path);
      update(path, { ...saved, draft: latest?.draft === doc.draft ? saved.file.text : latest?.draft ?? saved.file.text });
      if (relative) void refresh([relative]);
      return true;
    } catch (caught) {
      update(path, { error: String(caught), saving: false });
      if (restoredText !== undefined) throw caught;
      return false;
    } finally {
      if (queuedSaves.current.delete(path)) void save(path);
    }
  }

  async function restoreSnapshot(text: string) {
    if (!current || current.saving || isNoteDirty(current)) return false;
    const backup = settingsRef.current.recoveryEnabled
      ? "The current version will be kept as a snapshot."
      : "Snapshots are off. The current version will be replaced without a backup.";
    if (!await confirm("Restore this snapshot and save " + fileName(current.path) + "? " + backup)) return false;
    if (paneById(layoutRef.current, focusedRef.current).active !== current.path || !docsRef.current.includes(current)) {
      throw new Error("The active note changed. Review it before restoring.");
    }
    return save(current.path, text);
  }

  function saveDirtyNotes() {
    for (const doc of docsRef.current) {
      if (isNoteDirty(doc)) void save(doc.path);
    }
  }

  async function saveDirtyNotesAndWait() {
    for (const doc of docsRef.current) {
      if (isNoteDirty(doc)) await save(doc.path);
    }
  }

  /** `paths` are vault-relative. Null checks every open note. */
  async function refreshOpenFromDisk(paths: readonly string[] | null = null) {
    const changed = paths && root ? new Set(paths.map(path => projectKey(joinPath(root, path)))) : null;
    for (const doc of docsRef.current) {
      if (isNoteDirty(doc) || doc.saving) continue;
      if (changed && !changed.has(projectKey(doc.path))) continue;
      try {
        const next = await loadNoteDocument(doc.path);
        const latest = docsRef.current.find(item => item.path === doc.path);
        if (!latest || isNoteDirty(latest) || latest.saving) continue;
        if (next.file.text !== latest.file.text || next.file.mtimeMs !== latest.file.mtimeMs) update(doc.path, next);
      } catch {
        /* The note may have been moved or deleted. */
      }
    }
  }

  function openWikiSettings() {
    setPalette(null);
    setSettingsOpen(true);
  }

  async function reload(path: string) {
    const doc = docsRef.current.find(item => item.path === path);
    if (!doc || doc.saving) return;
    cancelAutoSave(path);
    if (isNoteDirty(doc) && !await confirm("Discard edits and reload from disk?")) return;
    try {
      const next = await loadNoteDocument(path);
      update(path, next);
    } catch (caught) {
      update(path, { error: String(caught) });
    }
  }

  async function close(paneId: string, path: string) {
    const stillOpen = layoutPaths(layoutRef.current).filter(item => item !== path || panes(layoutRef.current).some(pane => pane.id !== paneId && pane.tabs.includes(path)));
    const doc = docsRef.current.find(item => item.path === path);
    if (doc && !stillOpen.includes(path) && !await confirmWikiClose(doc)) return;
    if (!stillOpen.includes(path)) cancelAutoSave(path);
    const next = closeInLayout(layoutRef.current, paneId, path);
    layoutRef.current = next;
    setLayout(next);
    const remaining = layoutPaths(next);
    setDocs(currentDocs => currentDocs.filter(item => remaining.includes(item.path)));
    const pane = paneById(next, paneId);
    setFocusedPane(pane.id);
  }

  async function closeMany(paneId: string, paths: string[]) {
    const unique = [...new Set(paths)];
    const closing: string[] = [];
    for (const path of unique) {
      const stillOpen = panes(layoutRef.current).some(pane => pane.id !== paneId && pane.tabs.includes(path));
      const doc = docsRef.current.find(item => item.path === path);
      if (doc && !stillOpen && !await confirmWikiClose(doc)) continue;
      closing.push(path);
    }
    if (!closing.length) return;
    const next = closeTabsInLayout(layoutRef.current, paneId, closing);
    layoutRef.current = next;
    setLayout(next);
    const remaining = layoutPaths(next);
    for (const path of closing) if (!remaining.includes(path)) cancelAutoSave(path);
    setDocs(currentDocs => currentDocs.filter(item => remaining.includes(item.path)));
    setFocusedPane(paneById(next, paneId).id);
  }

  function applyTabDrop(drag: WikiTabDrag) {
    const tree = layoutRef.current;
    const before = new Set(panes(tree).map(pane => pane.id));
    const next = applyWikiTabDrop(tree, drag);
    layoutRef.current = next;
    setLayout(next);
    const created = panes(next).find(pane => !before.has(pane.id));
    setFocusedPane(created?.id ?? drag.targetPaneId ?? drag.stripPaneId ?? drag.paneId);
  }

  function cycleTab(delta: number) {
    const pane = paneById(layoutRef.current, focusedRef.current);
    if (pane.tabs.length < 2) return;
    const index = Math.max(0, pane.tabs.indexOf(pane.active));
    const path = pane.tabs[(index + delta + pane.tabs.length) % pane.tabs.length];
    const next = openInLayout(layoutRef.current, pane.id, path);
    layoutRef.current = next;
    setLayout(next);
    recordNav(pane.id, path);
  }

  function checkClosed(relative: string) {
    if (!root) return;
    const target = projectKey(joinPath(root, relative));
    for (const doc of docsRef.current) {
      const key = projectKey(doc.path);
      if (key === target || key.startsWith(target + "/")) throw new Error("Close " + fileName(doc.path) + " first.");
    }
  }

  useImperativeHandle(confirmChange, () => confirmVaultChange, []);
  async function confirmVaultChange() {
    if (fileChange.current.running || docsRef.current.some(doc => doc.saving)) {
      setError("Wait for notes to finish saving, then try again.");
      return false;
    }
    if (docsRef.current.some(isNoteDirty) && !await confirm("Discard unsaved changes to your notes?")) return false;
    await flushVaultWrites();
    return true;
  }

  async function flushVaultWrites() {
    flushLayout.current?.();
    await Promise.all([workspaceWrites.current.pending, settingsWrites.current.pending]);
  }

  async function prepareUpdate() {
    if (fileChange.current.running || docsRef.current.some(doc => doc.saving)) {
      throw new Error("Wait for notes to finish saving, then try again.");
    }
    if (docsRef.current.some(isNoteDirty)) throw new Error("Save your notes before updating.");
    await flushVaultWrites();
    await flushWorkspaceState();
  }

  async function openRecentVault(path: string) {
    try {
      const [found] = await foldersPresent([path]);
      if (!found) {
        setRecentVaults(current => current.filter(item => item !== path));
        setError("Could not find the vault folder " + path + ".");
        return;
      }
      if (await confirmVaultChange()) onRootChange(path);
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function openVault(newName?: string) {
    if (!desktop) {
      setError("Open ce-wiki on your desktop to choose a local folder.");
      return;
    }
    try {
      const picked = await openFolder({
        directory: true,
        multiple: false,
        title: newName ? "Choose where to create " + newName : "Open vault",
        defaultPath: root || undefined,
      });
      const path = pickedFolderPath(picked);
      if (!path || !await confirmVaultChange()) return;
      if (newName) {
        await createFolder(path, newName);
        onRootChange(joinPath(path, newName));
      } else if (!root || projectKey(path) !== projectKey(root)) {
        onRootChange(path);
      }
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function refreshAbsolute(path: string) {
    const relative = root && relativeTo(root, path);
    await refresh(relative ? [relative] : null);
  }

  async function createNote(name?: string, newPane = false, paneId = focusedRef.current) {
    if (!root) {
      setError("Open a vault first.");
      return;
    }
    try {
      const folder = settingsRef.current.newNoteFolder;
      const path = name === undefined
        ? (await createUniqueVaultNote(root, "Untitled", folder, "# Untitled\n\n")).absolute
        : await createVaultNote(root, name, folder);
      if (newPane) await openInNewPane(path);
      else await open(path, layoutRef.current, paneId);
      await refreshAbsolute(path);
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function createUnique() {
    await createNote(uniqueNoteName());
  }

  async function openRandom() {
    const pool = notesRef.current;
    if (!pool.length) {
      setError("No notes to open.");
      return;
    }
    await open(pool[Math.floor(Math.random() * pool.length)].absolute);
  }

  async function followLink() {
    const pane = paneById(layoutRef.current, focusedRef.current);
    const doc = docsRef.current.find(item => item.path === pane.active);
    if (!doc || !root) return;
    const offset = wikiEditor(pane.id, doc.path)?.caret() ?? null;
    const link = offset === null ? null : wikiLinkAt(doc.draft, offset);
    if (!link) {
      setError("Place the cursor on a [[wiki link]] first.");
      return;
    }
    if (vaultFiles.paths.includes(link.target)) return open(joinPath(root, link.target));
    const resolved = resolveWikiLink(relativeTo(root, doc.path) ?? doc.path, link.target, notesRef.current.map(note => note.path), aliasIndex(notesRef.current));
    if (resolved) await open(joinPath(root, resolved), layoutRef.current, pane.id, link.heading);
    else if (settingsRef.current.createMissingNotes) await createNote(link.target);
    else setError("Note not found: " + link.target);
  }

  function persistSettings(next: VaultSettings) {
    const parsed = parseVaultSettings(next);
    const showBacklinksChanged = parsed.showBacklinks !== settingsRef.current.showBacklinks;
    setSettings(parsed);
    settingsRef.current = parsed;
    if (showBacklinksChanged) {
      setRails(current => {
        if (parsed.showBacklinks) return openWikiRailPanel(current, "backlinks");
        const side = wikiSideOf(current, "backlinks");
        return side && current[side].active === "backlinks" ? closeWikiRailSide(current, side) : current;
      });
    }
    if (parsed.autoSave === "afterDelay") {
      for (const doc of docsRef.current) {
        if (isNoteDirty(doc)) scheduleAutoSave(doc.path);
      }
    } else {
      for (const path of [...autoSaveTimers.current.keys()]) cancelAutoSave(path);
    }
    if (!root) return;
    // Rapid edits must use the modification time from the previous write to this vault.
    const writes = settingsWrites.current;
    writes.pending = writes.pending.then(async () => {
      writes.mtime = (await saveVaultSettings(root, parsed, writes.mtime)).mtimeMs;
    }).catch(reason => {
      if (writes === settingsWrites.current) setError(String(reason));
    });
  }

  function hoverNote(note: VaultNote | null, x: number, y: number, openNow = false) {
    if (!settingsRef.current.hoverPreview) return;
    if (!note) {
      setHover(null);
      return;
    }
    if (openNow) {
      setHover(null);
      void open(note.absolute);
      return;
    }
    setHover(noteHover(note, x, y));
  }

  function hoverTag(tag: string | null, x: number, y: number, openNow = false) {
    if (!settingsRef.current.hoverPreview) return;
    if (!tag) {
      setHover(null);
      return;
    }
    if (openNow) {
      setHover(null);
      openPanelView("tags");
      return;
    }
    setHover(tagHover(tag, notesRef.current, x, y));
  }

  async function attachFiles(paneId: string, doc: NoteDocument, files: File[] | string[], dropOffset?: number) {
    if (!root || !files.length) return;
    const vault = settingsWrites.current;
    const folder = settingsRef.current.attachmentFolder;
    const editor = dropOffset === undefined ? wikiEditor(paneId, doc.path) : null;
    const caret = dropOffset ?? editor?.caret() ?? null;
    const range = editor?.selection() ?? (caret === null ? null : { start: caret, end: caret });
    const currentDoc = () => vaultReady.current && vault === settingsWrites.current
      ? docsRef.current.find(item => item.path === doc.path) : undefined;
    try {
      const { paths, errors } = await prepareAttachments(root, folder, files, () => !!currentDoc());
      // The project watcher publishes new paths asynchronously. Make references
      // resolvable as soon as they appear, including in a newly created folder.
      const newNotes = paths.filter(path => isVaultNote(path) && !notesRef.current.some(note => note.path === path));
      if (newNotes.length && currentDoc()) await refresh(newNotes);
      const latest = currentDoc();
      if (!latest) return;
      if (errors.length) setError(errors.join("\n"));
      if (!paths.length) return;
      const attachments = otherVaultFiles(paths, settingsRef.current.trashFolder).filter(path => !vaultFiles.paths.includes(path));
      if (attachments.length) {
        for (const path of attachments) pendingAttachments.current.add(path);
        setExtraFiles(previous => {
          const known = previous?.root === root ? previous.paths : [];
          return { root, paths: [...new Set([...known, ...attachments])] };
        });
      }
      // An asynchronous copy must never replace text typed during the transfer.
      const insert = attachmentInsertion(latest.draft, latest.draft === doc.draft ? range : null, paths,
        dropOffset === undefined ? "paste" : "drop");
      const surface = wikiEditor(paneId, doc.path);
      if (surface) surface.replaceRange(insert, insert.text);
      else update(doc.path, { draft: latest.draft.slice(0, insert.start) + insert.text + latest.draft.slice(insert.end) });
    } catch (caught) {
      if (vault === settingsWrites.current) setError(String(caught));
    }
  }

  function askVault(question: string) {
    setPendingAsk(question);
  }

  useEffect(() => {
    if (pendingAsk === null) return;
    if (!chatShowing) {
      setRails(current => openWikiRailPanel(current, "chat"));
      return;
    }
    if (typeof pendingAsk === "string") {
      setChatAsk(current => ({ text: pendingAsk, nonce: (current?.nonce ?? 0) + 1 }));
    } else {
      document.getElementById("wiki-chat")?.dispatchEvent(new CustomEvent("ce-wiki-attach-path", { detail: pendingAsk }));
    }
    setPendingAsk(null);
  }, [pendingAsk, chatShowing]);

  async function saveChatNote(title: string, text: string) {
    if (!root) return;
    try {
      const note = await createUniqueVaultNote(root, title, settingsRef.current.newNoteFolder, text);
      await open(note.absolute);
      await refresh([note.relative]);
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function writeNote(path: string, text: string) {
    const doc = docsRef.current.find(item => projectKey(item.path) === projectKey(path));
    if (doc) {
      update(doc.path, { draft: text });
      return;
    }
    if (!root) return;
    const relative = relativeTo(root, path);
    if (!relative) return;
    try {
      await markYours([slashPath(relative)]);
      await writeVaultNote(root, relative, text);
      await refresh([relative]);
    } catch (caught) {
      setError(String(caught));
    }
  }

  /** The selection of the focused pane. The Reading view has no editor, so its text must occur only once in the note. */
  function selectionRange(doc: NoteDocument): NoteRange | null {
    const paneId = focusedRef.current;
    const range = wikiEditor(paneId, doc.path)?.selection();
    if (range) return range;
    const selection = window.getSelection();
    const body = document.getElementById("wiki-editor-body-" + paneId);
    if (!selection || !body?.contains(selection.anchorNode) || !body.contains(selection.focusNode)) return null;
    return onlyOccurrence(doc.draft, selection.toString());
  }

  /** Changes the line with the cursor in the focused pane. */
  function editLine(change: (text: string, line: number) => string) {
    const pane = paneById(layoutRef.current, focusedRef.current);
    const doc = docsRef.current.find(item => item.path === pane.active);
    if (!doc) return;
    const caret = wikiEditor(pane.id, doc.path)?.caret() ?? null;
    if (caret === null) {
      setError("Place the cursor in the note first.");
      return;
    }
    update(doc.path, { draft: change(doc.draft, lineAt(doc.draft, caret)) });
  }

  async function insertTemplate(path: string) {
    if (!root || !current) return;
    try {
      const text = applyTemplate(await readVaultText(root, path), noteTitle(current.path));
      update(current.path, { draft: current.draft.replace(/\s*$/, "") + "\n\n" + text.replace(/\s*$/, "") + "\n" });
      setTemplateOpen(false);
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function openTemplates() {
    if (!root) return;
    try {
      setTemplates(await listTemplates(root, settingsRef.current.templatesFolder));
      setTemplateOpen(true);
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function changeVaultFiles(
    nextPath: (path: string) => string | null,
    apply: () => Promise<unknown>,
    links?: Awaited<ReturnType<typeof planVaultMove>>,
  ) {
    if (!root || fileChange.current.running) throw new Error("Wait for the current file operation to finish.");
    const edits = new Map(links?.updates.map(edit => [projectKey(joinPath(root, edit.path)), edit]));
    const rewriteDraft = (doc: NoteDocument) => {
      const relative = links && relativeTo(root, doc.path);
      if (!links || !relative || !isVaultNote(relative)) return doc.draft;
      return links.rewrite(relative, doc.draft);
    };
    const affected = docsRef.current.filter(doc => nextPath(doc.path) !== doc.path ||
      edits.has(projectKey(doc.path)) || rewriteDraft(doc) !== doc.draft);
    if (affected.some(doc => doc.saving)) throw new Error("Wait for the selected files to finish saving.");
    for (const doc of affected) {
      const edit = edits.get(projectKey(doc.path));
      if (edit && doc.file.text !== edit.before) throw new Error(fileName(doc.path) + " changed on disk. Review it before moving files.");
    }
    fileChange.current.running = true;
    fileChange.current.revision++;
    for (const doc of affected) update(doc.path, { saving: true });
    let applied = false;
    try {
      await apply();
      applied = true;
      layoutRef.current = rewriteLayoutPaths(layoutRef.current, nextPath);
      setLayout(layoutRef.current);
      setFocusedPane(paneById(layoutRef.current, focusedRef.current).id);
      setNav(current => rewriteNavPaths(current, nextPath));
      graphNote.current = nextPath(graphNote.current) ?? "";
    } finally {
      // Both a committed edit and a rolled-back write can change the mtime.
      // Keep the editor's save guard in sync without replacing a newer draft.
      const files = new Map<string, NoteDocument["file"]>();
      await Promise.all(affected.map(async doc => {
        const edit = edits.get(projectKey(doc.path));
        const path = applied ? nextPath(doc.path) : doc.path;
        if (!edit || !path) return;
        try {
          const { file } = await loadNoteDocument(path);
          if (file.text === (applied ? edit.after : doc.file.text)) files.set(doc.path, file);
          else setError("File changed on disk. Review " + path + " before saving.");
        } catch (caught) {
          setError(String(caught));
        }
      }));
      fileChange.current.running = false;
      // Keep the latest drafts on failure and never resume a save for a deleted path.
      docsRef.current = docsRef.current.flatMap(doc => {
        const path = nextPath(doc.path);
        if (!affected.some(item => item.path === doc.path)) return [doc];
        const file = files.get(doc.path) ?? doc.file;
        if (!applied) return [{ ...doc, file, saving: false }];
        if (path === null) return [];
        return [{ ...doc, path, file: { ...file, path }, draft: rewriteDraft(doc), saving: false }];
      });
      setDocs(docsRef.current);
      for (const doc of affected) {
        cancelAutoSave(doc.path);
        const queued = queuedSaves.current.delete(doc.path);
        const path = applied ? nextPath(doc.path) : doc.path;
        if (path === null) continue;
        if (queued) void save(path);
        else scheduleAutoSave(path);
      }
    }
  }

  const moveVaultFiles: MoveOpenFiles = async (moves, apply, onProgress) => {
    if (!root) throw new Error("The vault has closed.");
    if (!moves.length) return;
    const { planVaultMove } = await import("@/lib/wiki-move");
    const before = await savedNotes();
    const vault = settingsWrites.current;
    const revision = fileChange.current.revision;
    const links = await planVaultMove(moves, before, vaultFiles.paths,
      onProgress && ((checked, notes) => onProgress({ checked, notes })));
    // A long scan yields to the UI. Check the vault and open destinations again before writing.
    if (!vaultReady.current || vault !== settingsWrites.current || revision !== fileChange.current.revision) {
      throw new Error("The vault changed while finding references. Try the move again.");
    }
    const moved = movedPaths(moves, checkClosed, root);
    try {
      await changeVaultFiles(moved, async () => {
        onProgress?.("renaming");
        await markYours(links.updates.map(edit => edit.path));
        await apply(links.updates);
        onProgress?.("refreshing");
      }, links);
    } finally {
      // The native file list can still contain the old names until the watcher fires.
      await refresh(links.changed);
    }
  };

  function startRename(path: string) {
    if (!root || !relativeTo(root, path)) return;
    setPrompt({ kind: "rename", path, title: isVaultNote(path) ? "Rename note" : "Rename file", label: "New name", value: noteTitle(path) });
  }

  async function renameFile(path: string, name: string) {
    const from = root && relativeTo(root, path);
    const doc = docsRef.current.find(item => item.path === path);
    if (!root || !from || !doc || name === noteTitle(path)) return;
    if (/[\\/]/.test(name) || name === "." || name === "..") {
      setError("Enter a file name without a folder path.");
      return;
    }
    const nextName = isVaultNote(from)
      ? safeNoteFileName(name).replace(/\.md$/, from.slice(from.lastIndexOf(".")))
      : name;
    const to = from.slice(0, from.lastIndexOf("/") + 1) + nextName;
    if (to === from) return;
    try {
      if (isNoteDirty(doc) && !await save(path)) {
        setError("Save " + fileName(path) + " before renaming it.");
        return;
      }
      await moveVaultFiles([{ from, to }], updates => renameProjectPath(root, from, to, updates));
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function removeVaultFile(relative: string, apply: () => Promise<void>) {
    if (!root) return;
    const { useTrash, trashFolder } = settingsRef.current;
    await changeVaultFiles(removedPaths(joinPath(root, relative)),
      useTrash && isVaultNote(relative) ? () => moveNoteToTrash(root, relative, trashFolder) : apply);
    void refresh([relative]);
  }

  async function deleteCurrentFile() {
    const path = paneById(layoutRef.current, focusedRef.current).active;
    const relative = root && relativeTo(root, path);
    if (!root || !relative || path === GRAPH_TAB || confirmingDelete.current) return;
    const doc = docsRef.current.find(item => item.path === path);
    if (!doc) return;
    confirmingDelete.current = true;
    try {
      const trash = settingsRef.current.useTrash && isVaultNote(relative);
      const question = trash ? `Move “${relative}” to vault trash?` : `Delete “${relative}”?`;
      if (!await confirm(question + " All tabs for this file will close and unsaved edits will be lost.", { kind: "warning" })) return;
      if (!docsRef.current.some(item => item.path === path && item.draft === doc.draft)) return;
      await removeVaultFile(relative, () => deleteProjectPath(root, relative));
    } catch (caught) {
      setError(String(caught));
    } finally {
      confirmingDelete.current = false;
    }
  }

  function draftOf(path: string) {
    return docsRef.current.find(doc => doc.path === path)?.draft;
  }

  function changedWhileWriting(created: string[]) {
    return "The note changed, so its text was left as it was. Created " + created.join(", ") + ".";
  }

  async function extractCurrent(title: string) {
    if (!root || !current) return;
    const { path: source, draft } = current;
    const range = extracting.current?.draft === draft ? extracting.current.range : null;
    extracting.current = null;
    if (!range) {
      setError("The note changed. Select the text to extract again.");
      return;
    }
    try {
      const note = await createUniqueVaultNote(root, title, settingsRef.current.newNoteFolder, extractSelection(draft, range.start, range.end, title).note);
      if (draftOf(source) !== draft) throw new Error(changedWhileWriting([note.relative]));
      const target = wikiTargetFor(note.relative, notesRef.current.map(item => item.path));
      update(source, { draft: extractSelection(draft, range.start, range.end, title, target).source });
      await open(note.absolute);
      await refresh([note.relative]);
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function mergeCurrent(name: string) {
    if (!root || !current || !currentNote) return;
    const other = notesRef.current.find(note => note.title.toLowerCase() === name.toLowerCase() || note.path.toLowerCase() === name.toLowerCase());
    if (!other) {
      setError("Note not found: " + name);
      return;
    }
    try {
      update(current.path, { draft: mergeNotes(current.draft, other.text, other.title) });
      for (const pane of panes(layoutRef.current)) {
        if (pane.tabs.some(tab => projectKey(tab) === projectKey(other.absolute))) await close(pane.id, other.absolute);
      }
      if (layoutPaths(layoutRef.current).some(item => projectKey(item) === projectKey(other.absolute))) return;
      if (settingsRef.current.useTrash) await moveNoteToTrash(root, other.path, settingsRef.current.trashFolder);
      else await deleteProjectPath(root, other.path);
      await refresh([other.path]);
    } catch (caught) {
      setError(String(caught));
    }
  }

  async function splitCurrent() {
    if (!root || !current) return;
    const { path: source, draft } = current;
    const parts = splitNoteByHeadings(draft);
    if (!parts.length) {
      setError("Need at least two headings to split this note.");
      return;
    }
    try {
      const created: string[] = [];
      for (const part of parts) created.push((await createUniqueVaultNote(root, part.title, settingsRef.current.newNoteFolder, part.text)).relative);
      await refresh(created);
      if (draftOf(source) !== draft) throw new Error(changedWhileWriting(created));
      const catalog = [...notesRef.current.map(note => note.path), ...created];
      const links = created.map(path => "- [[" + wikiTargetFor(path, catalog) + "]]");
      update(source, { draft: "# " + noteTitle(source) + "\n\n" + links.join("\n") + "\n" });
    } catch (caught) {
      setError(String(caught));
    }
  }

  /** Opening the dialog can clear a selection in the Reading view, so it is read first. */
  function startExtract() {
    const path = paneById(layoutRef.current, focusedRef.current).active;
    const doc = docsRef.current.find(item => item.path === path);
    const range = doc && selectionRange(doc);
    if (!range) {
      setError("Select text to extract first.");
      return;
    }
    extracting.current = { range, draft: doc.draft };
    setPrompt({ kind: "extract", title: "Extract note", label: "New note title", value: "Untitled" });
  }

  async function submitPrompt(value: string) {
    if (!prompt) return;
    const { kind } = prompt;
    setPrompt(null);
    if (kind === "rename") await renameFile(prompt.path, value);
    else if (kind === "extract") await extractCurrent(value);
    else if (kind === "merge") await mergeCurrent(value);
    else if (kind === "tag-from") {
      setTagFrom(value);
      setPrompt({ kind: "tag-to", title: "Rename tag", label: "New tag", value });
    } else if (kind === "tag-to" && root) {
      try {
        // Open notes change as drafts below. Writing them here too would conflict with unsaved text.
        const open = new Set(docsRef.current.map(doc => projectKey(doc.path)));
        const closed = notesRef.current.filter(note => !open.has(projectKey(note.absolute)));
        await markYours(closed.filter(note => rewriteTag(note.text, tagFrom, value) !== note.text).map(note => note.path));
        await rewriteVaultTag(root, closed, tagFrom, value);
        for (const doc of docsRef.current) update(doc.path, { draft: rewriteTag(doc.draft, tagFrom, value) });
        await refresh();
      } catch (caught) {
        setError(String(caught));
      }
    }
  }

  const [extraFiles, setExtraFiles] = useState<{ root: string; paths: string[]; failed?: boolean } | null>(null);
  useEffect(() => {
    if (!visible || !root || !vaultOpened) {
      pendingAttachments.current.clear();
      setExtraFiles(null);
      return;
    }
    let current = true;
    void indexedFiles(root).then(paths => {
      if (!current) return;
      // A note refresh can finish before the same drop's attachments reach the file index.
      const pending = pendingAttachments.current;
      for (const path of pending) if (paths.includes(path)) pending.delete(path);
      setExtraFiles({ root, paths: otherVaultFiles(pending.size ? [...paths, ...pending] : paths, settings.trashFolder) });
    }).catch(reason => {
      if (!current) return;
      setExtraFiles({ root, paths: [], failed: true });
      setError("Could not search other vault files. " + String(reason));
    });
    return () => { current = false; };
  }, [visible, root, vaultOpened, revision, settings.trashFolder]);

  const vaultFiles = useMemo(() => {
    const paths = root && extraFiles?.root === root ? extraFiles.paths : [];
    return { root: root ?? "", paths, matches: wikiFiles(notes, paths), revision };
  }, [root, notes, extraFiles, revision]);

  const commands = useMemo(() => {
    const items: PaletteItem[] = [
      { id: "new-note", label: "New note", group: "Commands", run: () => void createNote() },
      { id: "close-tab", label: "Close tab", group: "Commands", run: () => closeSelection.current?.() },
      { id: "next-tab", label: "Next tab", group: "Commands", run: () => cycleTab(1) },
      { id: "previous-tab", label: "Previous tab", group: "Commands", run: () => cycleTab(-1) },
      { id: "unique-note", label: "Create unique note", group: "Commands", run: () => void createUnique() },
      { id: "random-note", label: "Open random note", group: "Commands", run: () => void openRandom() },
      { id: "insert-template", label: "Insert template", group: "Commands", run: () => void openTemplates() },
      { id: "quick-switcher", label: "Quick switcher", group: "Commands", run: () => setPalette("files") },
      { id: "nav-back", label: "Navigate back", group: "Commands", run: () => void goNav(-1) },
      { id: "nav-forward", label: "Navigate forward", group: "Commands", run: () => void goNav(1) },
      { id: "toggle-reading", label: "Cycle note view", group: "Commands", run: () => cycleView() },
      { id: "split-right", label: "Split right", group: "Commands", run: () => setLayout(splitLayout(layoutRef.current, focusedRef.current, "right")) },
      { id: "split-down", label: "Split down", group: "Commands", run: () => setLayout(splitLayout(layoutRef.current, focusedRef.current, "down")) },
      { id: "follow-link", label: "Follow wiki link under cursor", group: "Commands", run: () => void followLink() },
      { id: "format-table", label: "Format table", group: "Commands", run: () => editLine(formatMarkdownTable) },
      { id: "extract-note", label: "Extract selection to note", group: "Commands", run: () => startExtract() },
      { id: "merge-note", label: "Merge note into current", group: "Commands", run: () => setPrompt({ kind: "merge", title: "Merge note", label: "Note to merge", value: "" }) },
      { id: "split-note", label: "Split note by headings", group: "Commands", run: () => void splitCurrent() },
      { id: "rename-note", label: "Rename note", group: "Commands", run: () => { if (currentNote) startRename(currentNote.absolute); } },
      { id: "rename-tag", label: "Rename or merge tag", group: "Commands", run: () => setPrompt({ kind: "tag-from", title: "Rename tag", label: "Current tag", value: "" }) },
      { id: "delete-file", label: "Delete file", group: "Commands", run: () => void deleteCurrentFile() },
      { id: "show-search", label: "Search notes", group: "Commands", run: () => openPanelView("search") },
      { id: "show-graph", label: "Open graph", group: "Commands", run: () => openGraph(false) },
      { id: "show-local-graph", label: "Open local graph", group: "Commands", run: () => openGraph(true) },
      { id: "show-dataview", label: "Open Dataview", group: "Commands", run: () => openPanelView("dataview") },
      { id: "show-broken", label: "Show broken links", group: "Commands", run: () => openPanelView("broken") },
      { id: "show-orphans", label: "Show orphan notes", group: "Commands", run: () => openPanelView("orphans") },
      { id: "show-trash", label: "Open trash", group: "Commands", run: () => openPanelView("trash") },
      { id: "show-recovery", label: "Open file recovery", group: "Commands", run: () => openPanelView("recovery") },
      { id: "show-agent", label: "Open chat", group: "Commands", run: () => openPanelView("chat") },
      { id: "show-backlinks", label: "Show backlinks", group: "Commands", run: () => openPanelView("backlinks") },
      { id: "show-outline", label: "Show outline", group: "Commands", run: () => openPanelView("outline") },
      { id: "show-outgoing", label: "Show outgoing", group: "Commands", run: () => openPanelView("outgoing") },
      { id: "show-file-info", label: "Show file info", group: "Commands", run: () => openPanelView("fileInfo") },
      { id: "show-properties", label: "Show properties", group: "Commands", run: () => openPanelView("properties") },
      { id: "close-vault", label: "Close vault", group: "Commands", run: async () => {
        if (await confirmVaultChange()) onRootChange(undefined);
      } },
      { id: "open-vault", label: "Open vault", group: "Commands", run: () => void openVault() },
      ...recentVaults.filter(path => projectKey(path) !== projectKey(root ?? "")).slice(0, RECENT_SHOWN).map(path => ({
        id: "open-recent-vault:" + path, label: "Open recent vault: " + vaultName(path), group: "Commands", detail: path, run: () => void openRecentVault(path),
      })),
      { id: "vault-settings", label: "Vault settings", group: "Commands", run: () => openWikiSettings() },
      { id: "save-note", label: "Save note", group: "Commands", run: () => {
        const path = paneById(layoutRef.current, focusedRef.current).active;
        if (path) void save(path);
      } },
    ];
    return items.map(item => ({ ...item, detail: item.detail || wikiShortcutLabel(item.id, settings.shortcuts) }));
  }, [currentNote, root, recentVaults, settings.shortcuts, vaultFiles.paths]);

  const paletteItems = useMemo<PaletteItem[]>(() => {
    function fileItem(path: string, absolute: string, label: string): PaletteItem {
      return {
        id: path, label, detail: path, group: "Files",
        run: options => void (options?.newPane ? openInNewPane(absolute) : open(absolute)),
      };
    }
    const files = notes.map(note => fileItem(note.path, note.absolute,
      settings.showAliases && note.aliases[0] ? note.title + " · " + note.aliases[0] : note.title));
    if (palette === "files" && root && extraFiles?.root === root) {
      for (const path of extraFiles.paths) files.push(fileItem(path, joinPath(root, path), fileName(path)));
    }
    return [...files, ...commands];
  }, [notes, settings.showAliases, root, extraFiles, palette, commands]);

  useEffect(() => {
    const editor = editorPane.current;
    if (!active || !editor || settingsOpen || linkUrl || palette || prompt || templateOpen) return;
    return bindWikiMouseNav(editor, delta => void goNav(delta));
  }, [active, settingsOpen, linkUrl, palette, prompt, templateOpen]);

  function shortcutFor(event: KeyboardEvent) {
    if (!active || event.defaultPrevented || event.isComposing || isShortcutCapture() ||
        settingsOpen || linkUrl || palette || prompt || templateOpen) return;
    const key = wikiChatKey(event);
    if (!key || (!key.includes("+") && !/^F\d+$/.test(key))) return;
    if (!(event.target instanceof Element)) return;
    const command = wikiShortcutAction(key, settingsRef.current.shortcuts, event.target, editorPane.current);
    if (command && !document.querySelector("[aria-modal='true']")) return command;
  }

  function cycleView() {
    const pane = paneById(layoutRef.current, focusedRef.current);
    const order: NoteView[] = ["live", "preview", "source", "split"];
    const currentView = viewsRef.current[pane.id] ?? settingsRef.current.defaultView;
    const next = order[(order.indexOf(currentView) + 1) % order.length];
    setViews(currentViews => ({ ...currentViews, [pane.id]: next }));
  }

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const command = shortcutFor(event);
      if (!command || command === "delete-selection") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat && command !== "next-tab" && command !== "previous-tab") return;
      if (command === "command-palette") setPalette("commands");
      else commands.find(item => item.id === command)?.run();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [active, palette, settingsOpen, linkUrl, prompt, templateOpen, commands]);

  useEffect(() => {
    if (!vaultOpened) return;
    if (!visible) {
      if (settingsRef.current.autoSave === "onFocusChange") saveDirtyNotes();
      return;
    }
    const onBlur = () => {
      if (settingsRef.current.autoSave === "onFocusChange") saveDirtyNotes();
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [visible, vaultOpened]);

  useEffect(() => {
    return () => {
      for (const timer of autoSaveTimers.current.values()) window.clearTimeout(timer);
      autoSaveTimers.current.clear();
    };
  }, []);

  useEffect(() => {
    if (!active) {
      setWikiTabDropHandler(null);
      return;
    }
    setWikiTabDropHandler(applyTabDrop);
    return () => setWikiTabDropHandler(null);
  }, [active]);

  useEffect(() => {
    if (!active || !root) return;
    function onMention(event: Event) {
      const target = (event as CustomEvent<string>).detail;
      const path = vaultFiles.matches.find(file => file.path === target || joinPath(explorerRoot, file.path) === target);
      if (path) void open(joinPath(explorerRoot, path.path));
    }
    window.addEventListener("wiki-open-mention", onMention);
    return () => window.removeEventListener("wiki-open-mention", onMention);
  }, [active, root, vaultFiles]);

  useEffect(() => {
    if (!visible || root || restoring || palette) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      const command = wikiCommand(wikiChatKey(event) ?? "", {});
      if (command !== "quick-switcher" && command !== "command-palette") return;
      event.preventDefault();
      setPalette(command === "quick-switcher" ? "files" : "commands");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, root, restoring, palette, setPalette]);

  if (!vaultOpened) {
    if (!visible) return null;
    const opening = restoring || !!root;
    const pickerCommands = commands.filter(item => item.id === "open-vault" || item.id.startsWith("open-recent-vault:"));
    return <>
      <WindowBar desktop={desktop} onPalette={opening ? undefined : setPalette} />
      <VaultDialog
        opening={opening}
        error={error}
        onClearError={() => setError("")}
        recent={recentVaults.slice(0, RECENT_SHOWN)}
        onOpen={openVault}
        onRecent={openRecentVault}
      />
      {palette && !opening && <CommandPalette
        open mode={palette} loadingFiles={false} queryHint="Search recent vaults or type > for commands"
        items={[
          ...pickerCommands,
          { id: "browse", group: "Vaults", label: "Open vault", run: () => void openVault() },
          ...recentVaults.map(path => ({
            id: path, group: "Vaults", label: vaultName(path), detail: path, run: () => void openRecentVault(path),
          })),
        ]}
        onClose={() => setPalette(null)}
      />}
    </>;
  }

  const boxes = positions(layout);

  function renderSidePanelContent(side: WikiRailSide, view: WikiPanelView) {
    const meta = wikiRailMeta(view, rails.dataviewPanels);
    const panel = rails.dataviewPanels.find(item => item.id === view);
    function closePanel() {
      setRails(current => closeWikiRailSide(current, side));
      const toggle = document.getElementById(meta.buttonId);
      (toggle ?? document.getElementById(`wiki-${side}-rail`))?.focus();
    }

    if (view === "chat" && root) {
      const activeWrites = workspaceWrites.current;
      return (
        <ChatPanel
          embedded
          root={root}
          visible={visible && vaultOpened}
          paneId={focusedPane}
          notePath={current?.path ?? null}
          noteText={current && !current.file.binary && !current.file.tooLarge ? current.draft : null}
          notes={notes}
          openPaths={openPaths}
          model={chatModel}
          session={chatSession}
          contextLimit={settings.contextLimit}
          ask={chatAsk}
          onModel={setChatModel}
          onSession={setChatSession}
          onClose={closePanel}
          onBeforeSend={() => saveDirtyNotesAndWait()}
          onEdited={(paths, run) => {
            if (!vaultReady.current || workspaceWrites.current !== activeWrites) return;
            const file = run?.files[0];
            if (file && run?.files.length === 1) {
              const from = !file.undone && file.from ? file.from : file.path;
              const to = file.undone ? file.from : file.path;
              const removed = file.undone ? file.kind === "created" : file.kind === "deleted";
              const source = joinPath(root, from);
              const doc = docsRef.current.find(item => projectKey(item.path) === projectKey(source));
              if ((!doc || (!isNoteDirty(doc) && !doc.saving)) && (removed || (to && from !== to))) {
                const next = removed ? removedPaths(source) : movedPaths([{ from, to: to! }], () => {}, root);
                void changeVaultFiles(next, async () => {}).catch(reason => setError(String(reason)));
              }
            }
            void refreshOpenFromDisk(paths);
            void refresh(paths);
          }}
          onOpen={(path, heading) => void openLinked(path, focusedRef.current, heading)}
          onSaveNote={(title, text) => void saveChatNote(title, text)}
        />
      );
    }
    const closeButton = (
      <ExplorerHeaderButton id={`wiki-${side}-panel-close`} label={`Close ${side} panel`} onClick={closePanel}>
        <X id={`wiki-${side}-panel-close-icon`} size={14} aria-hidden="true" />
      </ExplorerHeaderButton>
    );
    const headerId = side === "right" && view !== "chat" ? "wiki-right-panel-title" : `wiki-${side}-title`;
    const indexStatus = indexing && <span id={`wiki-${side}-index-status`} className="min-w-0 truncate text-[11px] text-zinc-500">Indexing</span>;
    const HiddenIcon = settings.hideHiddenFiles ? Eye : EyeOff;
    const sidebarMetrics = wikiSidebarMetrics(settings);
    return (
      <>
        {(view !== "files" || !explorerRoot) && (
          <div id={headerId} className="flex h-9 shrink-0 items-center gap-1 border-b border-zinc-800 pr-1 pl-3 text-xs text-zinc-400">
            {panel ? (
              <DataviewPanelTitle key={panel.id} id={headerId} panel={panel}
                onSave={(name, icon, query) => setRails(state => ({
                  ...state,
                  dataviewPanels: state.dataviewPanels.map(item => item.id === panel.id ? { ...item, name, icon, query } : item),
                }))} />
            ) : <span id={headerId + "-text"} className="mr-auto truncate">{meta.label}</span>}
            {view !== "chat" && indexStatus}
            {closeButton}
          </div>
        )}
        {view === "chat" && (
          <p id="wiki-chat-empty-vault" className="p-3 text-xs text-zinc-400">Open a vault folder to chat with your notes.</p>
        )}
        {view === "files" && (explorerRoot ? (
          <ExplorerPanel
            instance="wiki-files"
            project={explorerRoot}
            projectName={vaultName(explorerRoot)}
            workspace={{ openChange, revealChange, revealInExplorer, reportError: setError }}
            visible={visible}
            reveal={folderReveal}
            chatFiles={{
              standalone: true,
              hideHeader: true,
              closeAction: closeButton,
              indexing,
              notesForCounts: settings.showFolderCounts && (!indexing || notes.length) ? notes : undefined,
              viewModeAction: (
                <ExplorerHeaderButton
                  id="wiki-toggle-hidden-files"
                  label={settings.hideHiddenFiles ? "Show hidden files" : "Hide hidden files"}
                  onClick={() => persistSettings({ ...settings, hideHiddenFiles: !settings.hideHiddenFiles })}
                >
                  <HiddenIcon id="wiki-hidden-files-icon" size={14} strokeWidth={1.75} aria-hidden="true" />
                </ExplorerHeaderButton>
              ),
              appearance: {
                fontSize: scaleByZoom(settings.sidebarFontSize, zoom),
                iconSize: scaleByZoom(sidebarMetrics.iconSize, zoom),
                rowHeight: scaleByZoom(sidebarMetrics.rowHeight, zoom),
                fontFamily: wikiFonts[settings.fontFamily],
                coloredFolders: settings.coloredFolders,
                folderBackgroundColors: settings.folderBackgroundColors,
                folderLines: settings.folderLines,
              },
              autoReveal: settings.autoReveal,
              onToggleAutoReveal: () => persistSettings({ ...settings, autoReveal: !settings.autoReveal }),
              hiddenFileGlobs: settings.hideHiddenFiles ? settings.hiddenFileGlobs : undefined,
              active: current && relativeTo(explorerRoot, current.path) || undefined,
              attach: (path, folder) => setPendingAsk(items => [
                ...(Array.isArray(items) ? items : []), { path, folder },
              ]),
              checkClosed,
              move: moveVaultFiles,
              remove: removeVaultFile,
              isDeleteShortcut: event => shortcutFor(event) === "delete-selection",
            }}
            onOpenFile={name => void open(joinPath(explorerRoot, name))}
          />
        ) : (
          <p id="wiki-explorer-empty" className="p-3 text-xs text-zinc-400">Open a vault folder to browse notes.</p>
        ))}
        {view === "search" && <SearchView root={explorerRoot} notes={notes} unsaved={unsaved} current={currentNote?.path ?? null} revision={revision} onOpen={(path, heading) => void openLinked(path, focusedRef.current, heading)} onAsk={askVault} onHover={hoverNote} />}
        {view === "tags" && <TagsView notes={notes} onOpen={path => void open(path)} onHoverTag={hoverTag} />}
        {panel && (
          <DataviewPanelResults key={panel.id} id={"wiki-" + panel.id} query={panel.query} custom
            notes={notes} current={currentNote} onOpen={path => void open(path)} />
        )}
        {view === "dataview" && (
          <DataviewPanel
            notes={notes}
            current={currentNote}
            saved={savedQueries}
            onOpen={path => void open(path)}
            onCreatePanel={(name, icon, query) => {
              const id = `dataview-${crypto.randomUUID()}` as const;
              setRails(state => addDataviewPanel(state, { id, name, icon, query }));
            }}
            onSaveQuery={(name, query) => {
              if (!root) return;
              const next = [...savedQueries.filter(item => item.query !== query), { id: String(Date.now()), name, query }];
              setSavedQueries(next);
              void saveSavedQueries(root, next).catch(reason => setError(String(reason)));
            }}
          />
        )}
        {view === "backlinks" && <BacklinksView notes={notes} path={currentNote?.path ?? ""} onOpen={path => void open(path)} onLinkMention={note => {
          if (!currentNote) return;
          void writeNote(note.absolute, linkUnlinkedMention(note.text, currentNote.title));
        }} />}
        {view === "outline" && <OutlineView note={currentNote} onHeading={(_line, text) => {
          const editorView = viewsRef.current[focusedPane] ?? settingsRef.current.defaultView;
          if (editorView === "source") setViews(currentViews => ({ ...currentViews, [focusedPane]: "live" }));
          recordNav(focusedPane, currentPath, text);
        }} />}
        {view === "outgoing" && <OutgoingLinksView notes={notes} path={currentNote?.path ?? ""} onOpen={path => void open(path)} />}
        {view === "fileInfo" && (
          <FileInfoView key={currentPath} doc={current} paneId={focusedPane} root={explorerRoot}
            excludeReferences={settings.excludeFileReferences} />
        )}
        {view === "properties" && (current ? (
          <div id="wiki-properties-view" className="min-h-0 flex-1 overflow-auto">
            <NoteProperties key={current.path} id="wiki-inspector-properties" frontmatter={parseFrontmatter(current.draft).data}
              text={current.draft} onChange={text => update(current.path, { draft: text })} />
          </div>
        ) : (
          <p id="wiki-properties-empty" className="px-3 py-2 text-xs text-zinc-500">Open a note to edit its properties.</p>
        ))}
        {view === "broken" && <BrokenLinksView notes={notes} onOpen={path => void open(path)} />}
        {view === "orphans" && (
          <OrphansView notes={notes} files={extraFiles?.root === root && !indexing ? extraFiles : null}
            excludeReferences={settings.excludeFileReferences} onOpen={path => void open(path)} />
        )}
        {view === "trash" && <TrashView items={trashItems} onRestore={path => {
          if (!root) return;
          void restoreTrashNote(root, path).then(restored => refresh([restored])).catch(reason => setError(String(reason)));
        }} />}
        {view === "recovery" && active && root && (
          <RecoveryView key={currentPath} root={root}
            relative={current && isVaultNote(current.path) ? relativeTo(root, current.path) ?? "" : ""}
            enabled={settings.recoveryEnabled} savedAt={current?.file.mtimeMs} savedText={current?.file.text}
            dirty={!!current && isNoteDirty(current)} saving={!!current?.saving}
            onRestore={restoreSnapshot} />
        )}
      </>
    );
  }

  return (
    <div id="wiki-root" className={visible ? "flex min-h-0 flex-1 flex-col" : "hidden"} inert={!visible}>
      <WindowBar desktop={desktop} vault={vaultName(explorerRoot)} shortcuts={settings.shortcuts} onPalette={setPalette} />
      <OpenWikiLink.Provider value={openExternalLink}>
      <NoteLinkSettings.Provider value={settings}>
      <VaultFiles.Provider value={vaultFiles}>
      <main id="wiki-workspace" className="relative flex min-h-0 flex-1">
        <ActivityRail
          side="left"
          rails={rails}
          onToggleIcon={toggleRailIcon}
          graphActive={graphActive}
          visible={visible}
          settingsOpen={settingsOpen}
          onActivateItem={activateRailItem}
          onMoveItem={moveRailItem}
          onOpenSettings={openWikiSettings}
        />
        {rails.left.open && rails.left.active && (
          <>
            <aside id="wiki-explorer" aria-label={wikiRailMeta(rails.left.active, rails.dataviewPanels).label} style={{ width: sidebar }} className="flex min-w-0 shrink-0 flex-col overflow-hidden bg-chrome">
              {renderSidePanelContent("left", rails.left.active)}
            </aside>
            <Splitter id="wiki-explorer-resize" orientation="vertical" size={sidebar} min={164} max={640}
              label="Resize sidebar" onResize={setSidebar} onReset={() => setSidebar(DEFAULT_VAULT_WORKSPACE.sidebar)} />
          </>
        )}
        <section id="wiki-editor-pane" ref={editorPane} className="relative flex min-w-0 flex-1 flex-col">
          {[...boxes.groups.entries()].map(([pane, box]) => {
            const paneDoc = docs.find(doc => doc.path === pane.active);
            const showingGraph = pane.active === GRAPH_TAB;
            const view = views[pane.id] ?? (paneDoc && isVaultNote(paneDoc.path) ? settings.defaultView : "source");
            return (
              <div
                id={"wiki-pane-" + pane.id}
                key={pane.id}
                data-wiki-body={pane.id}
                className={cn("absolute flex min-h-0 flex-col overflow-hidden", focusedPane === pane.id && "ring-1 ring-inset ring-sky-900")}
                style={{ left: box.x + "%", top: box.y + "%", width: box.width + "%", height: box.height + "%" }}
                onFocus={() => setFocusedPane(pane.id)}
                onMouseDown={event => {
                  if (event.button === 0 && focusedPane !== pane.id && event.target instanceof Element &&
                      event.target.closest("[id^='wiki-editor-body-']")) {
                    recordNav(pane.id, pane.active);
                  }
                  setFocusedPane(pane.id);
                }}
              >
                <WorkspaceTabs
                  closeSelection={currentPane.id === pane.id ? closeSelection : null}
                  settings={settings}
                  paneId={pane.id}
                  paths={pane.tabs}
                  docs={docs}
                  active={pane.active}
                  root={root}
                  onNewNote={root ? () => void createNote(undefined, false, pane.id) : undefined}
                  onSelect={path => {
                    const previous = pane.active;
                    if (previous && previous !== path && settingsRef.current.autoSave === "onFocusChange") void save(previous);
                    setFocusedPane(pane.id);
                    const next = openInLayout(layoutRef.current, pane.id, path);
                    layoutRef.current = next;
                    setLayout(next);
                    recordNav(pane.id, path);
                  }}
                  onClose={path => void close(pane.id, path)}
                  onRename={startRename}
                  onCloseMany={paths => void closeMany(pane.id, paths)}
                  onSplit={(paneId, direction) => {
                    const next = splitLayout(layoutRef.current, paneId, direction);
                    layoutRef.current = next;
                    setLayout(next);
                    setFocusedPane(panes(next).find(item => item.id !== paneId)?.id ?? paneId);
                  }}
                />
                {pane.tabs.includes(GRAPH_TAB) && (
                  <Activity mode={showingGraph ? "visible" : "hidden"}>
                    <GraphView
                      notes={notes}
                      active={graphNote.current}
                      local={graphLocal}
                      setLocal={setGraphLocal}
                      onOpen={path => void open(path, layoutRef.current, pane.id)}
                    />
                  </Activity>
                )}
                {showingGraph ? null : paneDoc ? (
                  <NoteEditor
                    paneId={pane.id}
                    doc={paneDoc}
                    view={view}
                    notes={notes}
                    heading={currentPane.id === pane.id && location?.path === pane.active ? location.heading : undefined}
                    settings={settings}
                    root={root}
                    onView={next => setViews(currentViews => ({ ...currentViews, [pane.id]: next }))}
                    onChange={text => update(paneDoc.path, { draft: text })}
                    onReload={() => void reload(paneDoc.path)}
                    onSave={() => void save(paneDoc.path)}
                    onClose={() => void close(pane.id, paneDoc.path)}
                    onOpenPath={(path, heading) => { void openLinked(path, pane.id, heading); }}
                    onOpenFolder={path => {
                      openPanelView("files");
                      setFolderReveal(previous => ({ path, expand: true, nonce: (previous?.nonce ?? 0) + 1 }));
                    }}
                    onCreateNote={name => void createNote(name)}
                    onError={message => setError(message)}
                    onSplit={direction => {
                      const next = splitLayout(layoutRef.current, pane.id, direction);
                      layoutRef.current = next;
                      setLayout(next);
                      setFocusedPane(panes(next).find(item => item.id !== pane.id)?.id ?? pane.id);
                    }}
                    onFollowLink={() => {
                      focusedRef.current = pane.id;
                      setFocusedPane(pane.id);
                      void followLink();
                    }}
                    onHoverNote={hoverNote}
                    onHoverTag={hoverTag}
                    onAttachFiles={(files, offset) => void attachFiles(pane.id, paneDoc, files, offset)}
                    onInsertTemplate={() => void openTemplates()}
                    onRename={root && relativeTo(root, paneDoc.path) ? () => startRename(paneDoc.path) : undefined}
                    onDelete={currentPane.id === pane.id && root && relativeTo(root, paneDoc.path) ? deleteCurrentFile : undefined}
                    onBack={() => void goNav(-1)}
                    onForward={() => void goNav(1)}
                  />
                ) : (
                  <section className="m-auto flex w-full max-w-[350px] flex-col gap-1 overflow-y-auto p-5" aria-label="Vault actions">
                    <h2 className="mb-3 truncate px-2 text-[18px] font-semibold">{vaultName(explorerRoot)}</h2>
                    {([
                      ["new-note", FilePlus2, "New note", () => void createNote()],
                      ["quick-switcher", Search, "Search vault files", () => setPalette("files")],
                      ["command-palette", Command, "All commands", () => setPalette("commands")],
                    ] as const).map(([action, Icon, label, run]) => (
                      <button key={action} id={action + "-" + pane.id} type="button" onClick={run}
                        className="flex items-center gap-3 rounded-md px-2 py-2 text-left text-[13px] text-zinc-300 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-teal-500">
                        <Icon size={16} aria-hidden="true" />
                        <span className="flex-1">{label}</span>
                        <kbd className="text-[11px] text-zinc-400">{wikiShortcutLabel(action, settings.shortcuts, true)}</kbd>
                      </button>
                    ))}
                  </section>
                )}
                <TabDropOverlay paneId={pane.id} />
              </div>
            );
          })}
          {[...boxes.dividers.entries()].map(([split, box]) => (
            <div
              id={"wiki-split-" + split.id}
              key={split.id}
              role="separator"
              aria-orientation={split.row ? "vertical" : "horizontal"}
              className={cn("absolute z-10 bg-zinc-800", split.row ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize")}
              style={split.row
                ? { left: `calc(${box.x + box.width * split.ratio}% - 2px)`, top: box.y + "%", height: box.height + "%" }
                : { top: `calc(${box.y + box.height * split.ratio}% - 2px)`, left: box.x + "%", width: box.width + "%" }}
              onPointerDown={event => {
                event.preventDefault();
                const host = event.currentTarget.parentElement;
                if (!host) return;
                const move = (moveEvent: PointerEvent) => {
                  const rect = host.getBoundingClientRect();
                  const ratio = split.row ? (moveEvent.clientX - rect.left - rect.width * box.x / 100) / (rect.width * box.width / 100)
                    : (moveEvent.clientY - rect.top - rect.height * box.y / 100) / (rect.height * box.height / 100);
                  setLayout(currentLayout => resize(currentLayout, split.id, ratio));
                };
                const up = () => {
                  window.removeEventListener("pointermove", move);
                  window.removeEventListener("pointerup", up);
                };
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
              }}
            />
          ))}
        </section>
        {rails.right.open && rails.right.active && (
          <>
            <Splitter id="wiki-right-panel-resize" orientation="vertical" size={rightPanelWidth} min={220} max={640} invert
              label="Resize right sidebar" onResize={setRightPanelWidth} onReset={() => setRightPanelWidth(DEFAULT_VAULT_WORKSPACE.rightPanelWidth)} />
            <aside id="wiki-right-panel" aria-label={wikiRailMeta(rails.right.active, rails.dataviewPanels).label} style={{ width: rightPanelWidth }} className="flex min-w-0 shrink-0 flex-col overflow-hidden border-l border-zinc-800 bg-chrome">
              {renderSidePanelContent("right", rails.right.active)}
            </aside>
          </>
        )}
        <ActivityRail
          side="right"
          rails={rails}
          onToggleIcon={toggleRailIcon}
          graphActive={graphActive}
          visible={visible}
          settingsOpen={settingsOpen}
          onActivateItem={activateRailItem}
          onMoveItem={moveRailItem}
          onOpenSettings={openWikiSettings}
        />
        {error && (
          <div id="wiki-workspace-error" role="alert" className="absolute inset-x-4 bottom-3 z-30 flex items-center justify-between rounded border border-red-900 bg-zinc-900 p-3 text-xs text-red-300">
            <span id="wiki-workspace-error-text">{error}</span>
            <button id="wiki-error-close" type="button" aria-label="Dismiss" onClick={() => setError("")}>Dismiss</button>
          </div>
        )}
      </main>
      </VaultFiles.Provider>
      </NoteLinkSettings.Provider>
      </OpenWikiLink.Provider>
      {visible && linkUrl && <LinkDialog url={linkUrl} onClose={() => setLinkUrl(null)} />}
      <CommandPalette
        open={Boolean(palette) && visible}
        mode={palette ?? "files"}
        items={paletteItems}
        loadingFiles={palette === "files" && !!root && extraFiles?.root !== root}
        onClose={() => setPalette(null)}
        onCreate={(query, newPane) => void createNote(query, newPane)}
        onAsk={askVault}
      />
      <SettingsDialog
        open={settingsOpen && visible}
        vaultPath={explorerRoot}
        recentVaults={recentVaults}
        settings={settings}
        rails={rails}
        onToggleIcon={toggleRailIcon}
        onMoveItem={(item, side, index, band) => setRails(current => moveWikiRailItem(current, item, side, index, band, "all"))}
        onChange={persistSettings}
        prepareUpdate={prepareUpdate}
        onClose={() => setSettingsOpen(false)}
        onOpenVault={recentPath => {
          setSettingsOpen(false);
          if (recentPath) void openRecentVault(recentPath);
          else void openVault();
        }}
      />
      <PromptDialog
        open={Boolean(prompt) && visible}
        title={prompt?.title ?? ""}
        label={prompt?.label ?? ""}
        value={prompt?.value ?? ""}
        selectEnd={prompt?.kind === "rename" ? (isVaultNote(prompt.path) ? prompt.value.length : prompt.value.lastIndexOf(".")) : undefined}
        onSubmit={value => void submitPrompt(value)}
        onClose={() => setPrompt(null)}
      />
      <ChoiceDialog
        open={templateOpen && visible}
        title="Insert template"
        items={templates.map(item => ({ id: item.path, label: item.name, detail: item.path }))}
        onPick={path => void insertTemplate(path)}
        onClose={() => setTemplateOpen(false)}
      />
      {visible && settings.hoverPreview && <HoverPreview target={hover} onOpen={path => { setHover(null); void open(path); }} />}
      {visible && <TabDragGhost />}
      {visible && <RailDragGhost panels={rails.dataviewPanels} />}
      {visible && <WikiZoomKeys />}
    </div>
  );
}
