import type { LegacyVaultTabSizes } from "../../../types/git";
import { openGraphInLayout } from "./wiki-layout";
import { parseWikiShortcuts } from "./wiki-shortcuts";
import type { Layout, Pane } from "./chat-panes";
import { slashPath } from "./wiki-links";

export const VAULT_DIR = ".ce-ade-vault";
export const VAULT_SETTINGS = VAULT_DIR + "/settings.json";
export const VAULT_WORKSPACE = VAULT_DIR + "/workspace.json";
export const VAULT_RULES_DIR = VAULT_DIR + "/rules";
export const VAULT_SKILLS_DIR = VAULT_DIR + "/skills";
/** Keep the saved session prefix so existing vault chats remain discoverable. */
export const VAULT_AGENT_SESSION = "knowledge-vault";

/** Whether a chat belongs to this vault. Keep in step with `vault::is_session` in Rust. */
export function isVaultSession(name: string) {
  return name === VAULT_AGENT_SESSION || name.startsWith(VAULT_AGENT_SESSION + "-");
}

export type NoteView = "source" | "preview" | "live" | "split";
export const WIKI_NOTE_PANELS = ["backlinks", "outline", "outgoing", "properties"] as const;
type WikiNotePanel = typeof WIKI_NOTE_PANELS[number];
export type DataviewPanelSpec = { id: `dataview-${string}`; name: string; icon: string; query: string };
export type WikiPanelView = "fileInfo" | "files" | "search" | "tags" | "dataview" | "broken" | "orphans" | "trash" | "recovery" | "chat" | WikiNotePanel | DataviewPanelSpec["id"];
export type WikiRailAction = "graph";
export type WikiRailItem = WikiPanelView | WikiRailAction;
export type WikiRailEntry = WikiRailItem | "settings";
export type WikiRailSide = "left" | "right";
export const WIKI_RAIL_BANDS = ["top", "center", "bottom"] as const;
export type WikiRailBand = typeof WIKI_RAIL_BANDS[number];
export type WikiLeftView = WikiPanelView | "vault";
export type WikiAutoSave = "off" | "afterDelay" | "onFocusChange";

export const DEFAULT_WIKI_LEFT_TOP: readonly WikiRailItem[] = [
  "files",
  "tags",
  "graph",
  "dataview",
];
export const DEFAULT_WIKI_LEFT_BOTTOM: readonly WikiRailItem[] = [];
export const DEFAULT_WIKI_RIGHT_TOP: readonly WikiRailItem[] = ["fileInfo", "search", "chat", ...WIKI_NOTE_PANELS];
export const DEFAULT_WIKI_RIGHT_BOTTOM: readonly WikiRailItem[] = ["broken", "orphans", "trash", "recovery"];
export const WIKI_RAIL_VERSION = 5;

export const WIKI_PANEL_VIEWS: readonly WikiPanelView[] = [
  "files",
  "search",
  "tags",
  "dataview",
  "broken",
  "orphans",
  "trash",
  "recovery",
  "chat",
  "fileInfo",
  ...WIKI_NOTE_PANELS,
];

export const WIKI_RAIL_ITEMS: readonly WikiRailItem[] = [
  ...DEFAULT_WIKI_LEFT_TOP,
  ...DEFAULT_WIKI_LEFT_BOTTOM,
  ...DEFAULT_WIKI_RIGHT_TOP,
  ...DEFAULT_WIKI_RIGHT_BOTTOM,
];

export type WikiRailSlot = {
  open: boolean;
  active: WikiPanelView | null;
  order: WikiRailItem[];
  topCount: number;
  centerCount: number;
};

export type WikiRailState = {
  dataviewPanels: DataviewPanelSpec[];
  hidden: WikiRailEntry[];
  left: WikiRailSlot;
  right: WikiRailSlot;
};

const linkStyles = ["default", "underlined", "bold", "highlighted", "plain"] as const;
const linkIcons = ["none", "external", "link", "globe", "note"] as const;

export type VaultSettings = {
  version: 1;
  defaultView: NoteView;
  shortcuts: Record<string, string>;
  newNoteFolder: string;
  autoReveal: boolean;
  hideHiddenFiles: boolean;
  hiddenFileGlobs: string;
  attachmentFolder: string;
  showBacklinks: boolean;
  liveMaxWidth: number | null;
  previewMaxWidth: number | null;
  sourceMaxWidth: number | null;
  splitMaxWidth: number | null;
  showFrontmatter: boolean;
  createMissingNotes: boolean;
  openLinksInNewPane: boolean;
  externalLinkTarget: "default" | "modal";
  externalLinkStyle: typeof linkStyles[number];
  externalLinkIcon: typeof linkIcons[number];
  internalLinkStyle: typeof linkStyles[number];
  internalLinkIcon: typeof linkIcons[number];
  showUnresolvedLinks: boolean;
  foldHeadings: boolean;
  fontFamily: "default" | "sans" | "serif" | "mono";
  sidebarFontSize: number;
  sidebarRowHeight: number;
  coloredFolders: boolean;
  folderBackgroundColors: boolean;
  folderLines: boolean;
  showFolderCounts: boolean;
  tabFontSize: number;
  tabHeight: number;
  tabMaxWidth: number;
  fontSize: number;
  editorFontSize: number;
  wordWrap: boolean;
  showLineNumbers: boolean;
  minimap: boolean;
  tabSize: number;
  insertSpaces: boolean;
  autoSave: WikiAutoSave;
  autoSaveDelay: number;
  templatesFolder: string;
  trashFolder: string;
  showProperties: boolean;
  excludeFileReferences: boolean;
  showAliases: boolean;
  hoverPreview: boolean;
  useTrash: boolean;
  recoveryEnabled: boolean;
  recoveryLimit: number;
  /** Provider for writing in a note. Empty uses the chat's provider and model. */
  inlineAgent: string;
  inlineModel: string;
  /** Suggests text while typing in Source view. */
  ghostText: boolean;
  /** Characters of the open note that one request may include. */
  contextLimit: number;
};

export type VaultWorkspace = {
  version: 1;
  sidebar: number;
  leftOpen: boolean;
  leftView: WikiLeftView;
  railVersion: number;
  dataviewPanels: DataviewPanelSpec[];
  hiddenRailItems: WikiRailEntry[];
  leftOrder: WikiRailItem[];
  leftTopCount: number;
  leftCenterCount: number;
  rightOrder: WikiRailItem[];
  rightTopCount: number;
  rightCenterCount: number;
  rightPanelOpen: boolean;
  rightPanelView: WikiPanelView | null;
  rightPanelWidth: number;
  focusedPane: string;
  layout: Layout;
  views: Record<string, NoteView>;
  chatOpen: boolean;
  chatWidth: number;
  chatAgent: string;
  chatModel: string;
  chatSession: string;
};

export const DEFAULT_VAULT_SETTINGS: VaultSettings = {
  version: 1,
  defaultView: "live",
  shortcuts: {},
  newNoteFolder: "",
  autoReveal: true,
  hideHiddenFiles: true,
  hiddenFileGlobs: ".trash\n.obsidian",
  attachmentFolder: "attachments",
  showBacklinks: true,
  liveMaxWidth: null,
  previewMaxWidth: null,
  sourceMaxWidth: null,
  splitMaxWidth: null,
  showFrontmatter: false,
  createMissingNotes: true,
  openLinksInNewPane: false,
  externalLinkTarget: "default",
  externalLinkStyle: "default",
  externalLinkIcon: "none",
  internalLinkStyle: "default",
  internalLinkIcon: "none",
  showUnresolvedLinks: true,
  foldHeadings: true,
  fontFamily: "default",
  sidebarFontSize: 13,
  sidebarRowHeight: 22,
  coloredFolders: false,
  folderBackgroundColors: false,
  folderLines: false,
  showFolderCounts: false,
  tabFontSize: 12,
  tabHeight: 36,
  tabMaxWidth: 192,
  fontSize: 14,
  editorFontSize: 11,
  wordWrap: true,
  showLineNumbers: true,
  minimap: false,
  tabSize: 2,
  insertSpaces: true,
  autoSave: "afterDelay",
  autoSaveDelay: 1000,
  templatesFolder: "Templates",
  trashFolder: ".ce-ade-vault/trash",
  showProperties: true,
  excludeFileReferences: true,
  showAliases: true,
  hoverPreview: true,
  useTrash: true,
  recoveryEnabled: true,
  recoveryLimit: 20,
  inlineAgent: "",
  inlineModel: "",
  ghostText: false,
  contextLimit: 12000,
};

export function emptyPane(id = "wiki-pane"): Pane {
  return { kind: "pane", id, tabs: [], active: "" };
}

export const DEFAULT_VAULT_WORKSPACE: VaultWorkspace = {
  version: 1,
  sidebar: 252,
  leftOpen: true,
  leftView: "files",
  railVersion: WIKI_RAIL_VERSION,
  dataviewPanels: [],
  hiddenRailItems: [],
  leftOrder: [...DEFAULT_WIKI_LEFT_TOP, ...DEFAULT_WIKI_LEFT_BOTTOM],
  leftTopCount: DEFAULT_WIKI_LEFT_TOP.length,
  leftCenterCount: 0,
  rightOrder: [...DEFAULT_WIKI_RIGHT_TOP, ...DEFAULT_WIKI_RIGHT_BOTTOM],
  rightTopCount: DEFAULT_WIKI_RIGHT_TOP.length,
  rightCenterCount: 0,
  rightPanelOpen: true,
  rightPanelView: "chat",
  rightPanelWidth: 340,
  focusedPane: "wiki-pane",
  layout: emptyPane(),
  views: {},
  chatOpen: true,
  chatWidth: 340,
  chatAgent: "",
  chatModel: "",
  chatSession: VAULT_AGENT_SESSION,
};

function asRecord(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function asString(value: unknown, fallback: string) {
  return typeof value === "string" ? value : fallback;
}

function asBool(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function asNumber(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function asView(value: unknown, fallback: NoteView): NoteView {
  return value === "source" || value === "preview" || value === "live" || value === "split" ? value : fallback;
}

function asAutoSave(value: unknown, fallback: WikiAutoSave): WikiAutoSave {
  return value === "off" || value === "afterDelay" || value === "onFocusChange" ? value : fallback;
}

export function isDataviewPanelId(value: unknown): value is DataviewPanelSpec["id"] {
  return typeof value === "string" && /^dataview-[a-z0-9-]+$/i.test(value);
}

function readDataviewPanels(raw: unknown): DataviewPanelSpec[] {
  const panels: DataviewPanelSpec[] = [];
  if (!Array.isArray(raw)) return panels;
  for (const entry of raw) {
    const { id, name, icon, query } = asRecord(entry) ?? {};
    if (!isDataviewPanelId(id) || panels.some(panel => panel.id === id)) continue;
    if (typeof name !== "string" || !name.trim() || typeof query !== "string" || !query.trim()) continue;
    panels.push({ id, name: name.trim(), icon: asString(icon, "Table"), query });
  }
  return panels;
}

export function isWikiPanelView(value: unknown): value is WikiPanelView {
  return isDataviewPanelId(value) || WIKI_PANEL_VIEWS.includes(value as WikiPanelView);
}

export function isWikiRailItem(value: unknown): value is WikiRailItem {
  return value === "graph" || isWikiPanelView(value);
}

function clampCount(value: unknown, length: number, fallback = length) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(length, Math.round(value)));
}

export function wikiRailBands(order: readonly WikiRailItem[], topCount: number, centerCount = 0) {
  const count = clampCount(topCount, order.length);
  const end = count + clampCount(centerCount, order.length - count, 0);
  return {
    top: order.slice(0, count),
    center: order.slice(count, end),
    bottom: order.slice(end),
  };
}

export function wikiSidePanels(order: readonly WikiRailItem[]): WikiPanelView[] {
  return order.filter(isWikiPanelView);
}

export function wikiSideOf(rails: WikiRailState, item: WikiRailItem): WikiRailSide | null {
  if (rails.left.order.includes(item)) return "left";
  if (rails.right.order.includes(item)) return "right";
  return null;
}

export function otherWikiSide(side: WikiRailSide): WikiRailSide {
  return side === "left" ? "right" : "left";
}

function placeRailItem(order: readonly WikiRailItem[], item: WikiRailItem, index: number): WikiRailItem[] {
  const from = order.indexOf(item);
  const next = order.filter(entry => entry !== item);
  const at = from >= 0 && from < index ? index - 1 : index;
  next.splice(Math.max(0, Math.min(at, next.length)), 0, item);
  return next;
}

function activePanelFor(order: readonly WikiRailItem[], preferred: unknown): WikiPanelView | null {
  const panels = wikiSidePanels(order);
  if (!panels.length) return null;
  return isWikiPanelView(preferred) && panels.includes(preferred) ? preferred : panels[0];
}

function readRailOrder(rawOrder: unknown, rawTopCount: unknown, rawCenterCount: unknown, fallback: readonly WikiRailItem[], fallbackTop: number, items: ReadonlySet<WikiRailItem>) {
  const source = Array.isArray(rawOrder) ? rawOrder : fallback;
  const boundary = clampCount(Array.isArray(rawOrder) ? rawTopCount : fallbackTop, source.length);
  const centerEnd = boundary + clampCount(rawCenterCount, source.length - boundary, 0);
  const order: WikiRailItem[] = [];
  let topCount = 0;
  let centerCount = 0;
  for (const [index, entry] of source.entries()) {
    if (!items.has(entry) || order.includes(entry)) continue;
    order.push(entry);
    if (index < boundary) topCount += 1;
    else if (index < centerEnd) centerCount += 1;
  }
  return { order, topCount, centerCount };
}

function assignWikiRailItems(leftRead: ReturnType<typeof readRailOrder>, rightRead: ReturnType<typeof readRailOrder>, items: ReadonlySet<WikiRailItem>) {
  const left = wikiRailBands(leftRead.order, leftRead.topCount, leftRead.centerCount);
  const right = wikiRailBands(rightRead.order, rightRead.topCount, rightRead.centerCount);
  // Left wins duplicates without moving the remaining right icons between bands.
  for (const band of WIKI_RAIL_BANDS) {
    right[band] = right[band].filter(item => !leftRead.order.includes(item));
  }
  for (const item of items) {
    if (leftRead.order.includes(item) || rightRead.order.includes(item)) continue;
    if (item === "fileInfo") right.top.unshift(item);
    else if (DEFAULT_WIKI_LEFT_BOTTOM.includes(item)) left.bottom.push(item);
    else if (DEFAULT_WIKI_LEFT_TOP.includes(item) || isDataviewPanelId(item)) left.top.push(item);
    else if (DEFAULT_WIKI_RIGHT_BOTTOM.includes(item)) right.bottom.push(item);
    else right.top.push(item);
  }
  return {
    leftOrder: [...left.top, ...left.center, ...left.bottom],
    leftTopCount: left.top.length,
    leftCenterCount: left.center.length,
    rightOrder: [...right.top, ...right.center, ...right.bottom],
    rightTopCount: right.top.length,
    rightCenterCount: right.center.length,
  };
}

export function addDataviewPanel(rails: WikiRailState, panel: DataviewPanelSpec): WikiRailState {
  const side = wikiSideOf(rails, "dataview") ?? "left";
  const { order, topCount, centerCount } = rails[side];
  const bands = wikiRailBands(order, topCount, centerCount);
  const band = WIKI_RAIL_BANDS.find(key => bands[key].includes("dataview")) ?? "top";
  const next = { ...rails, dataviewPanels: [...rails.dataviewPanels, panel] };
  const placed = moveWikiRailItem(next, panel.id, side, bands[band].indexOf("dataview") + 1, band, "all");
  return openWikiRailPanel(placed, panel.id);
}

export function moveWikiRailItem(
  rails: WikiRailState,
  item: WikiRailItem,
  side: WikiRailSide,
  index?: number,
  band?: WikiRailBand,
  indexScope: "visible" | "all" = "visible",
): WikiRailState {
  const bands: Record<WikiRailSide, Record<WikiRailBand, WikiRailItem[]>> = {
    left: wikiRailBands(rails.left.order, rails.left.topCount, rails.left.centerCount),
    right: wikiRailBands(rails.right.order, rails.right.topCount, rails.right.centerCount),
  };
  let fromSide: WikiRailSide | null = null;
  let fromBand: WikiRailBand | null = null;
  for (const s of ["left", "right"] as const) {
    for (const b of WIKI_RAIL_BANDS) {
      if (bands[s][b].includes(item)) {
        fromSide = s;
        fromBand = b;
      }
    }
  }
  const targetBand: WikiRailBand = band ?? fromBand ?? "top";
  // Drag targets count rendered buttons, while the stored order includes hidden ones.
  if (indexScope === "visible" && index !== undefined && rails.hidden.length) {
    const target = bands[side][targetBand];
    const visible = target.filter(entry => !rails.hidden.includes(entry));
    const from = visible.indexOf(item);
    if (from >= 0 && (index === from || index === from + 1)) return rails;
    index = index < visible.length ? target.indexOf(visible[index]) : target.length;
  }
  if (fromSide === side && fromBand === targetBand) {
    bands[side][targetBand] = placeRailItem(bands[side][targetBand], item, index ?? bands[side][targetBand].length);
  } else {
    if (fromSide && fromBand) {
      bands[fromSide][fromBand] = bands[fromSide][fromBand].filter(entry => entry !== item);
    }
    const dest = bands[side][targetBand];
    const at = Math.max(0, Math.min(index ?? dest.length, dest.length));
    dest.splice(at, 0, item);
  }
  const nextLeftOrder = [...bands.left.top, ...bands.left.center, ...bands.left.bottom];
  const nextRightOrder = [...bands.right.top, ...bands.right.center, ...bands.right.bottom];
  const nextLeft: WikiRailSlot = {
    ...rails.left,
    order: nextLeftOrder,
    topCount: bands.left.top.length,
    centerCount: bands.left.center.length,
  };
  const nextRight: WikiRailSlot = {
    ...rails.right,
    order: nextRightOrder,
    topCount: bands.right.top.length,
    centerCount: bands.right.center.length,
  };
  if (fromSide && fromSide !== side && isWikiPanelView(item)) {
    const source = fromSide === "left" ? nextLeft : nextRight;
    const dest = side === "left" ? nextLeft : nextRight;
    const sourcePanels = wikiSidePanels(source.order);
    source.active = source.active === item ? (sourcePanels[0] ?? null) : activePanelFor(source.order, source.active);
    if (!sourcePanels.length) source.open = false;
    dest.active = item;
    dest.open = true;
  } else {
    nextLeft.active = activePanelFor(nextLeft.order, nextLeft.active);
    nextRight.active = activePanelFor(nextRight.order, nextRight.active);
    if (!nextLeft.active) nextLeft.open = false;
    if (!nextRight.active) nextRight.open = false;
  }
  return { ...rails, left: nextLeft, right: nextRight };
}

export function toggleWikiRailPanel(rails: WikiRailState, view: WikiPanelView): WikiRailState {
  const side = wikiSideOf(rails, view);
  if (!side) return rails;
  const slot = rails[side];
  if (slot.open && slot.active === view) {
    return { ...rails, [side]: { ...slot, open: false } };
  }
  return { ...rails, [side]: { ...slot, open: true, active: view } };
}

export function openWikiRailPanel(rails: WikiRailState, view: WikiPanelView): WikiRailState {
  const side = wikiSideOf(rails, view);
  if (!side) return rails;
  const slot = rails[side];
  if (slot.open && slot.active === view) return rails;
  return { ...rails, [side]: { ...slot, open: true, active: view } };
}

export function closeWikiRailSide(rails: WikiRailState, side: WikiRailSide): WikiRailState {
  const slot = rails[side];
  if (!slot.open) return rails;
  return { ...rails, [side]: { ...slot, open: false } };
}

function asLeft(value: unknown): WikiLeftView {
  return value === "vault" || isWikiPanelView(value) ? value : "files";
}

function editorWidth(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function parseVaultSettings(raw: unknown, legacyTabs?: LegacyVaultTabSizes): VaultSettings {
  const data = asRecord(raw) ?? {};
  // The old readable line length was 48rem. Explicit null means the user cleared the limit.
  const legacyWidth = data.readableLineLength === true ? 768 : null;
  return {
    version: 1,
    defaultView: asView(data.defaultView, DEFAULT_VAULT_SETTINGS.defaultView),
    shortcuts: parseWikiShortcuts(data.shortcuts),
    autoReveal: asBool(data.autoReveal, DEFAULT_VAULT_SETTINGS.autoReveal),
    hideHiddenFiles: asBool(data.hideHiddenFiles, DEFAULT_VAULT_SETTINGS.hideHiddenFiles),
    hiddenFileGlobs: asString(data.hiddenFileGlobs, DEFAULT_VAULT_SETTINGS.hiddenFileGlobs),
    newNoteFolder: slashPath(asString(data.newNoteFolder, DEFAULT_VAULT_SETTINGS.newNoteFolder)).replace(/^\/+|\/+$/g, ""),
    attachmentFolder: slashPath(asString(data.attachmentFolder, DEFAULT_VAULT_SETTINGS.attachmentFolder)).replace(/^\/+|\/+$/g, "") || "attachments",
    showBacklinks: asBool(data.showBacklinks, DEFAULT_VAULT_SETTINGS.showBacklinks),
    liveMaxWidth: data.liveMaxWidth === undefined ? legacyWidth : editorWidth(data.liveMaxWidth),
    previewMaxWidth: data.previewMaxWidth === undefined ? legacyWidth : editorWidth(data.previewMaxWidth),
    sourceMaxWidth: editorWidth(data.sourceMaxWidth),
    splitMaxWidth: editorWidth(data.splitMaxWidth),
    showFrontmatter: asBool(data.showFrontmatter, DEFAULT_VAULT_SETTINGS.showFrontmatter),
    createMissingNotes: asBool(data.createMissingNotes, DEFAULT_VAULT_SETTINGS.createMissingNotes),
    openLinksInNewPane: asBool(data.openLinksInNewPane, DEFAULT_VAULT_SETTINGS.openLinksInNewPane),
    externalLinkTarget: data.externalLinkTarget === "modal" ? "modal" : DEFAULT_VAULT_SETTINGS.externalLinkTarget,
    externalLinkStyle: linkStyles.find(style => style === data.externalLinkStyle) ?? DEFAULT_VAULT_SETTINGS.externalLinkStyle,
    externalLinkIcon: linkIcons.find(icon => icon === data.externalLinkIcon) ?? DEFAULT_VAULT_SETTINGS.externalLinkIcon,
    internalLinkStyle: linkStyles.find(style => style === data.internalLinkStyle) ?? DEFAULT_VAULT_SETTINGS.internalLinkStyle,
    internalLinkIcon: linkIcons.find(icon => icon === data.internalLinkIcon) ?? DEFAULT_VAULT_SETTINGS.internalLinkIcon,
    showUnresolvedLinks: asBool(data.showUnresolvedLinks, DEFAULT_VAULT_SETTINGS.showUnresolvedLinks),
    foldHeadings: asBool(data.foldHeadings, DEFAULT_VAULT_SETTINGS.foldHeadings),
    fontFamily: data.fontFamily === "sans" || data.fontFamily === "serif" || data.fontFamily === "mono"
      ? data.fontFamily : DEFAULT_VAULT_SETTINGS.fontFamily,
    sidebarFontSize: Math.round(asNumber(data.sidebarFontSize, DEFAULT_VAULT_SETTINGS.sidebarFontSize, 10, 18)),
    sidebarRowHeight: Math.round(asNumber(data.sidebarRowHeight, DEFAULT_VAULT_SETTINGS.sidebarRowHeight, 14, 40)),
    coloredFolders: asBool(data.coloredFolders, DEFAULT_VAULT_SETTINGS.coloredFolders),
    folderBackgroundColors: asBool(data.folderBackgroundColors, DEFAULT_VAULT_SETTINGS.folderBackgroundColors),
    folderLines: asBool(data.folderLines, DEFAULT_VAULT_SETTINGS.folderLines),
    showFolderCounts: asBool(data.showFolderCounts, DEFAULT_VAULT_SETTINGS.showFolderCounts),
    tabFontSize: Math.round(asNumber(data.tabFontSize ?? legacyTabs?.knowledgeFontSize, DEFAULT_VAULT_SETTINGS.tabFontSize, 10, 20)),
    tabHeight: Math.round(asNumber(data.tabHeight ?? legacyTabs?.knowledgeHeight, DEFAULT_VAULT_SETTINGS.tabHeight, 28, 60)),
    tabMaxWidth: Math.round(asNumber(data.tabMaxWidth ?? legacyTabs?.knowledgeMaxWidth, DEFAULT_VAULT_SETTINGS.tabMaxWidth, 96, 400)),
    fontSize: asNumber(data.fontSize, DEFAULT_VAULT_SETTINGS.fontSize, 10, 32),
    editorFontSize: asNumber(data.editorFontSize, DEFAULT_VAULT_SETTINGS.editorFontSize, 8, 32),
    wordWrap: asBool(data.wordWrap, DEFAULT_VAULT_SETTINGS.wordWrap),
    showLineNumbers: asBool(data.showLineNumbers, DEFAULT_VAULT_SETTINGS.showLineNumbers),
    minimap: asBool(data.minimap, DEFAULT_VAULT_SETTINGS.minimap),
    tabSize: asNumber(data.tabSize, DEFAULT_VAULT_SETTINGS.tabSize, 1, 8),
    insertSpaces: asBool(data.insertSpaces, DEFAULT_VAULT_SETTINGS.insertSpaces),
    autoSave: asAutoSave(data.autoSave, DEFAULT_VAULT_SETTINGS.autoSave),
    autoSaveDelay: asNumber(data.autoSaveDelay, DEFAULT_VAULT_SETTINGS.autoSaveDelay, 200, 60000),
    templatesFolder: slashPath(asString(data.templatesFolder, DEFAULT_VAULT_SETTINGS.templatesFolder)).replace(/^\/+|\/+$/g, "") || "Templates",
    trashFolder: slashPath(asString(data.trashFolder, DEFAULT_VAULT_SETTINGS.trashFolder)).replace(/^\/+|\/+$/g, "") || ".ce-ade-vault/trash",
    showProperties: asBool(data.showProperties, DEFAULT_VAULT_SETTINGS.showProperties),
    excludeFileReferences: asBool(data.excludeFileReferences, DEFAULT_VAULT_SETTINGS.excludeFileReferences),
    showAliases: asBool(data.showAliases, DEFAULT_VAULT_SETTINGS.showAliases),
    hoverPreview: asBool(data.hoverPreview, DEFAULT_VAULT_SETTINGS.hoverPreview),
    useTrash: asBool(data.useTrash, DEFAULT_VAULT_SETTINGS.useTrash),
    recoveryEnabled: asBool(data.recoveryEnabled, DEFAULT_VAULT_SETTINGS.recoveryEnabled),
    recoveryLimit: Math.floor(asNumber(data.recoveryLimit, DEFAULT_VAULT_SETTINGS.recoveryLimit, 1, 100)),
    inlineAgent: asString(data.inlineAgent, DEFAULT_VAULT_SETTINGS.inlineAgent),
    inlineModel: asString(data.inlineModel, DEFAULT_VAULT_SETTINGS.inlineModel),
    ghostText: asBool(data.ghostText, DEFAULT_VAULT_SETTINGS.ghostText),
    contextLimit: Math.round(asNumber(data.contextLimit, DEFAULT_VAULT_SETTINGS.contextLimit, 1000, 100000)),
  };
}

function parseLayout(value: unknown): Layout {
  const data = asRecord(value);
  if (!data) return emptyPane();
  if (data.kind === "pane" && typeof data.id === "string") {
    const tabs = Array.isArray(data.tabs) ? data.tabs.filter((item): item is string => typeof item === "string") : [];
    const active = typeof data.active === "string" && tabs.includes(data.active) ? data.active : tabs[0] ?? "";
    return { kind: "pane", id: data.id, tabs, active };
  }
  if (data.kind === "split" && typeof data.id === "string") {
    return {
      kind: "split",
      id: data.id,
      row: data.row !== false,
      ratio: asNumber(data.ratio, 0.5, 0.15, 0.85),
      first: parseLayout(data.first),
      second: parseLayout(data.second),
    };
  }
  return emptyPane();
}

export function parseVaultWorkspace(raw: unknown): VaultWorkspace {
  const data = asRecord(raw) ?? {};
  const layout = parseLayout(data.layout);
  const views: Record<string, NoteView> = {};
  const rawViews = asRecord(data.views);
  if (rawViews) {
    for (const [key, value] of Object.entries(rawViews)) views[key] = asView(value, DEFAULT_VAULT_SETTINGS.defaultView);
  }
  const leftDefaultOrder = [...DEFAULT_WIKI_LEFT_TOP, ...DEFAULT_WIKI_LEFT_BOTTOM];
  const rightDefaultOrder = [...DEFAULT_WIKI_RIGHT_TOP, ...DEFAULT_WIKI_RIGHT_BOTTOM];
  const dataviewPanels = readDataviewPanels(data.dataviewPanels);
  const items = new Set([...WIKI_RAIL_ITEMS, ...dataviewPanels.map(panel => panel.id)]);
  const leftRead = readRailOrder(data.leftOrder, data.leftTopCount, data.leftCenterCount, leftDefaultOrder, DEFAULT_WIKI_LEFT_TOP.length, items);
  const rightRead = readRailOrder(data.rightOrder, data.rightTopCount, data.rightCenterCount, rightDefaultOrder, DEFAULT_WIKI_RIGHT_TOP.length, items);
  const railVersion = asNumber(data.railVersion, 1, 1, WIKI_RAIL_VERSION);
  if (railVersion < 2) {
    const at = leftRead.order.indexOf("search");
    if (at >= 0) {
      leftRead.order.splice(at, 1);
      if (at < leftRead.topCount) leftRead.topCount -= 1;
      if (!rightRead.order.includes("search")) {
        rightRead.order.unshift("search");
        rightRead.topCount += 1;
      }
    }
  }
  // Only upgrade the old default. Keep custom orders and any later moves back to the left.
  if (
    railVersion < 3 &&
    leftRead.topCount === 6 && leftRead.order.join() === "files,tags,graph,dataview,trash,recovery" &&
    rightRead.topCount === 2 && rightRead.order.join() === "search,chat,broken,orphans"
  ) {
    leftRead.order = leftDefaultOrder;
    leftRead.topCount = DEFAULT_WIKI_LEFT_TOP.length;
    rightRead.order = rightDefaultOrder;
    rightRead.topCount = DEFAULT_WIKI_RIGHT_TOP.length;
  }
  const assigned = assignWikiRailItems(leftRead, rightRead, items);
  const chatOpen = asBool(data.chatOpen, DEFAULT_VAULT_WORKSPACE.chatOpen);
  const chatWidth = asNumber(data.chatWidth, DEFAULT_VAULT_WORKSPACE.chatWidth, 260, 640);
  const leftPanels = wikiSidePanels(assigned.leftOrder);
  const rightPanels = wikiSidePanels(assigned.rightOrder);
  const parsedLeftView = asLeft(data.leftView === "history" ? "recovery" : data.leftView);
  const leftActive = activePanelFor(assigned.leftOrder, parsedLeftView === "vault" ? "files" : parsedLeftView);
  // Keep a visible sidebar in preference to the old, separate note inspector.
  const sidebarOpen = asBool(data.rightPanelOpen, chatOpen);
  const restoreInspector = railVersion < 4 && data.rightOpen === true && !sidebarOpen;
  const notePanel = data.rightView === "history" ? "recovery" : WIKI_NOTE_PANELS.find(view => view === data.rightView) ?? "backlinks";
  const preferred = restoreInspector ? notePanel : data.rightPanelView ?? "chat";
  // When a panel was retired, prefer a surviving saved icon over newly added ones.
  const requested = preferred === "history" ? "recovery" : preferred;
  const rightPanelView = activePanelFor(assigned.rightOrder,
    isWikiPanelView(requested) ? requested : rightRead.order.find(item => isWikiPanelView(item) && rightPanels.includes(item)));
  const rightPanelOpen = rightPanels.length > 0 && (restoreInspector || (sidebarOpen && data.rightPanelView !== "graph"));
  const rightPanelWidth = asNumber(restoreInspector ? data.rightWidth : data.rightPanelWidth, chatWidth, 220, 640);
  const leftOpen = leftPanels.length > 0 && asBool(data.leftOpen, true);
  const focusedPane = asString(data.focusedPane, DEFAULT_VAULT_WORKSPACE.focusedPane);
  // Move a visible legacy graph into the editor, keeping its button on the same rail.
  const graph = (data.leftView === "graph" && asBool(data.leftOpen, true))
    || (data.rightPanelView === "graph" && asBool(data.rightPanelOpen, chatOpen))
    ? openGraphInLayout(layout, focusedPane) : null;
  return {
    version: 1,
    sidebar: asNumber(data.sidebar, DEFAULT_VAULT_WORKSPACE.sidebar, 164, 420),
    leftOpen: leftOpen && data.leftView !== "graph",
    leftView: leftActive ?? "files",
    railVersion: WIKI_RAIL_VERSION,
    dataviewPanels,
    hiddenRailItems: Array.isArray(data.hiddenRailItems)
      ? [...new Set(data.hiddenRailItems.filter((item): item is WikiRailEntry => item === "settings" || items.has(item)))]
      : [],
    ...assigned,
    rightPanelOpen,
    rightPanelView,
    rightPanelWidth,
    focusedPane: graph?.paneId ?? focusedPane,
    layout: graph?.layout ?? layout,
    views,
    chatOpen,
    chatWidth,
    chatAgent: asString(data.chatAgent, DEFAULT_VAULT_WORKSPACE.chatAgent),
    chatModel: asString(data.chatModel, DEFAULT_VAULT_WORKSPACE.chatModel),
    chatSession: typeof data.chatSession === "string" && (isVaultSession(data.chatSession) || /^legacy-[01]-[a-zA-Z0-9_-]+$/.test(data.chatSession)) ? data.chatSession : DEFAULT_VAULT_WORKSPACE.chatSession,
  };
}

export function parseJsonFile(text: string) {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function serializeVaultFile(value: unknown) {
  return JSON.stringify(value, null, 2) + "\n";
}
