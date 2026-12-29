

export type DirKind = "file" | "folder";

export interface ExplorerIgnoreEntry {
  path: string;
  folder: boolean;
}


export interface ExplorerIgnoreMark {
  path: string;
  agent: boolean;
  suggestion: boolean;
}

export type ClipboardFilePaths = string[];

export interface DirEntry {
  name: string;
  relativePath: string;
  kind: DirKind;
}

export interface DirSearch {
  entries: DirEntry[];
  truncated: boolean;
}

export type CommitVerbosity = "quick" | "descriptive";

export type ThinkingMode = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

/** A model from the models.dev catalog. Prices are USD per million tokens. */
export interface ModelDates {
  /** Display-only source for an unversioned family alias. */
  estimatedFrom?: string;
  releaseDate?: string | null;
  lastUpdated?: string | null;
}

export interface AgentModelQuote extends ModelDates {
  inputModalities?: string[];
  id: string;
  name: string;
  inputPerMillion: number;
  outputPerMillion: number;
  cacheReadPerMillion?: number;
  cacheWritePerMillion?: number;
}

export interface CatalogGroupPayload {
  agent: string;
  models: (Omit<AgentModelQuote, "inputPerMillion" | "outputPerMillion"> & {
    inputPerMillion: number | null;
    outputPerMillion: number | null;
  })[];
}

export interface AgentModelGroup {
  agent: string;
  models: AgentModelQuote[];
}

/** A model id a saved agent session advertised. */
export interface AdvertisedModel {
  inputModalities?: string[];
  fast?: boolean;
  id: string;
  name: string;
  /**
   * Thinking levels this model offers. Missing means the provider has not said.
   * An empty list means the model has no thinking control.
   */
  efforts?: ThinkingMode[];
}

/** Models one saved chat reported. Newest chats are first. */
export interface SessionModelCatalog {
  agent: string;
  session: string;
  cwd: string;
  models: AdvertisedModel[];
}

export type AiPrompts = [string, string, string];

export interface StandaloneDocument {
  path: string;
  file: import("./workbench").TextFile;
}

export interface CliOpen {
  files: string[];
  folders: string[];
  errors: string[];
  forwarded: boolean;
}

export interface RevealInExplorerOptions {
  openFolder: boolean;
}

export interface Project {
  id: string;
  /** Previous settings ID for windows that have not yet migrated their local selection. */
  legacyId?: string;
  name: string;
  path: string;
  paths: { machineGuid: string; path: string }[];
  localPath: boolean;
  pinned: boolean;
  /** Milliseconds since the Unix epoch. Zero when the project has never been opened. */
  lastOpenedAt: number;
}

/**
 * A named group in the projects sidebar.
 * It only organizes projects inside the app. It is not a folder on disk.
 */
export interface ProjectGroup {
  id: string;
  name: string;
  /** Project ids in the order they were added. A project belongs to at most one group. */
  projectIds: string[];
}

export type EditorLineNumbers = "on" | "off" | "relative";
export type EditorWhitespace = "none" | "boundary" | "selection" | "trailing" | "all";
export type EditorCursorStyle = "line" | "block" | "underline";
export type EditorAutoSave = "off" | "afterDelay" | "onFocusChange";

export interface EditorSettings {
  /** Empty uses the app's monospace font. */
  fontFamily: string;
  fontSize: number;
  /** Zero uses 1.6 times the font size. */
  lineHeight: number;
  ligatures: boolean;
  tabSize: number;
  insertSpaces: boolean;
  wordWrap: boolean;
  wrapGlobs: string;
  noWrapGlobs: string;
  completionEnabled: boolean;
  completionAlwaysIgnore: string;
  completionModel: string;
  completionDelay: number;
  completionMultiline: boolean;
  completionTokens: number;
  foldLevels: number[];
  foldSubLevels: boolean;
  minimap: boolean;
  lineNumbers: EditorLineNumbers;
  renderWhitespace: EditorWhitespace;
  stickyScroll: boolean;
  bracketPairs: boolean;
  autoCloseTag: boolean;
  autoRenameTag: boolean;
  autoRenameTagLanguages: string;
  cursorStyle: EditorCursorStyle;
  smoothScrolling: boolean;
  autoSave: EditorAutoSave;
  /** Milliseconds. Used when `autoSave` is `afterDelay`. */
  autoSaveDelay: number;
  formatOnSave: boolean;
  languageServersEnabled: boolean;
  /** Built-in servers missing from a saved list are added back on load. */
  languageServers: LanguageServerConfig[];
}

/** A language server the editor starts over stdio for each project. */
export interface LanguageServerConfig {
  id: string;
  label: string;
  /** Monaco language ids this server handles. */
  languages: string[];
  /** Program and arguments. */
  command: string[];
  enabled: boolean;
}

export type AgentPermissionMode =
  | "read-project-strict"
  | "edit-project-ask"
  | "full-access"
  | "policy";

export interface CustomAgent {
  name: string;
  label: string;
  argv: string[];
}

export type McpTransport = "stdio" | "http" | "sse";

/** A name/value pair for an MCP environment variable or HTTP header. */
export interface McpPair {
  name: string;
  value: string;
}

/** An MCP server the agent can call. Saved in ce-wiki.json and passed to the agent service. */
export interface McpServer {
  id: string;
  name: string;
  enabled: boolean;
  transport: McpTransport;
  /** Executable for a stdio server. */
  command: string;
  args: string[];
  env: McpPair[];
  /** Endpoint for an http or sse server. */
  url: string;
  headers: McpPair[];
}

/** A short sound the app can play. `none` stays quiet. */
export type AgentSoundId = "none" | "chime" | "bell" | "pop" | "ding" | "soft" | "knock" | "alert";

/** Sound and Windows notification for an agent event. */
export interface AgentAlertRule {
  sound: AgentSoundId;
  /** Show a Windows notification. */
  notify: boolean;
}

/**
 * What ce-wiki does when an agent needs approval or a turn ends.
 * An older settings file omits this and gets the defaults.
 */
export interface AgentAlerts {
  /** Stay quiet while this window is focused and that chat is on screen. */
  whenBackground: boolean;
  done: AgentAlertRule;
  approval: AgentAlertRule;
  attention: AgentAlertRule;
  failure: AgentAlertRule;
  cancelled: AgentAlertRule;
}

export type ParallelChats = "share" | "worktree" | "wait";

export interface AgentSettings {
  defaultAgent: string;
  permissionMode: AgentPermissionMode;
  /** JSON policy applied when `permissionMode` is `policy`. */
  policyJson: string;
  /**
   * Tool names and command heads that are denied even when the permission mode would allow them.
   * Missing from an older settings file, which then uses the defaults. An empty list means they are all off.
   */
  alwaysAsk: string[];
  /** Zero means no turn timeout. */
  timeoutSecs: number;
  codexIdleSecs?: number;
  cacheChatPages?: boolean;
  suggestWorktreeNames?: boolean;
  /** Leaves running turns to the agent service when ce-wiki closes. Missing means true. */
  keepRunning?: boolean;
  worktreeNameModel?: string;
  /** What a chat does while another one edits the same project. Missing means `share`. */
  parallelChats?: ParallelChats;
  /** Default Vercel AI Gateway model for Ask AI on an agent approval. */
  approvalAskModel?: string;
  /** Default thinking level for Ask AI. Empty leaves thinking to the model. */
  approvalAskThinking?: ThinkingMode | "";
  /** Agent name to model id. A missing agent uses the adapter default. */
  models: Record<string, string>;
  /** Agent name to default thinking level. A missing agent uses the adapter default. */
  thinking: Record<string, ThinkingMode>;
  /** Agent name to model ids left out of the composer model picker. */
  hiddenModels: Record<string, string[]>;
  /** Agent name to model id to default thinking level. Wins over `thinking` for that model. */
  modelFast: Record<string, Record<string, boolean>>;
  modelThinking: Record<string, Record<string, ThinkingMode>>;
  alerts: AgentAlerts;
  /**
   * Agents offered in the editor agent menu.
   * `null` means every agent, which is what a settings file saved before this list means.
   */
  enabledAgents: string[] | null;
  /**
   * Agent names in menu order. Empty means the built-in order, which is what a settings file saved before this list means.
   */
  agentOrder: string[];
  /** When a provider runs out of usage, continue the chat on the next enabled provider. Missing means off. */
  autoContinue?: boolean;
  customAgents: CustomAgent[];
  /** MCP servers sent to the agent. */
  mcpServers: McpServer[];
  /** Expose the built-in computer use MCP server (`ce-wiki-computer`) to agents. */
  computerUse: boolean;
  codeMode: "off" | "readOnly" | "full";
  /** What runs new chats. */
  chatRuntime: "daemon";
  codeGraph?: boolean;
  /** Commands and tools the user allowed for every project. Missing from an older settings file. */
  permissionAllow: AgentPermissionRule[];
  /** Saved work-mode overlays and custom modes. Missing or empty means the built-in catalog. */
  workModes?: ModeDefinition[];
}

export type ModeEngine = "turn" | "pipeline" | "cheap" | "swarm";
export type ModeNodeKind = "turn" | "route" | "jev" | "parallel" | "join" | "review" | "verify" | "engine" | "finish";
export type ModeEdgeWhen = "always" | "on-escalate" | "on-fix" | "on-fail";
export type ModePermission = "inherit" | AgentPermissionMode;
export type ModeToolId = "browser" | "questions" | "tasks" | "computer" | "codemode" | string;

export interface ModeContextFlags {
  rules: boolean;
  skills: boolean;
  mcp: boolean;
  taskGuidance: boolean;
  allModels: boolean;
}

export interface ModeNode {
  id: string;
  kind: ModeNodeKind;
  title: string;
  instruction: string;
  provider: string | null;
  model: string | null;
  thinking: ThinkingMode | null;
  permission: ModePermission;
  tools: ModeToolId[] | null;
  isolate: boolean;
  engine?: "cheap" | "swarm";
}

export interface ModeEdge {
  from: string;
  to: string;
  when: ModeEdgeWhen;
}

export interface ModeGraph {
  nodes: ModeNode[];
  edges: ModeEdge[];
}

/** One Agent Chat work mode: built-in overlay or a user-created mode. */
export interface ModeDefinition {
  id: string;
  label: string;
  hint: string;
  builtin: boolean;
  hidden: boolean;
  slash?: string;
  permission: ModePermission;
  context: ModeContextFlags;
  provider: string | null;
  model: string | null;
  thinking: ThinkingMode | null;
  tools: ModeToolId[] | null;
  graph: ModeGraph;
}

/** Resolved turn policy sent with a prompt. Rust uses this when present. */
export interface ModeSpec {
  id: string;
  engine: ModeEngine;
  simple: boolean;
  permission: AgentPermissionMode | null;
  tools: ModeToolId[] | null;
  graph?: ModeGraph;
  jevAllModels?: boolean;
}

/** One remembered agent permission. `key` is the match used on later requests. */
export interface AgentPermissionRule {
  key: string;
  label: string;
}

/** Where http(s) links from the terminal, markdown, docs, and settings open. */
export type LinkTarget = "internal" | "default";

/** Which keyboard shortcut submits a message in the agent chat composer. */
export type ChatSendKey = "enter" | "ctrl-enter";

export interface ChatSettings {
  sendKey: ChatSendKey;
  autoLists: boolean;
  spellCheck: boolean;
}

export type AiChatProvider = "vercel" | "openrouter" | "cloudflare" | "requesty" | "litellm";

export type AiChatRegion = "global" | "eu";

export interface AiChatAlertRule {
  sound: AgentSoundId;
  notify: boolean;
}

export interface AiChatAlerts {
  whenBackground: boolean;
  done: AiChatAlertRule;
  failure: AiChatAlertRule;
  cancelled: AiChatAlertRule;
}

/** Read-only AI Chat. Provider keys stay in the credential manager. */
export interface AiChatSettings {
  fast: boolean;
  provider: AiChatProvider;
  models: Record<string, string>;
  /** Provider id to model ids hidden from the AI Chat picker. */
  hiddenModels: Record<string, string[]>;
  /** Reasoning effort for the next request. Empty leaves the provider default. */
  thinking: string;
  cloudflareAccountId: string;
  requestyRegion: AiChatRegion;
  litellmBaseUrl: string;
  alerts: AiChatAlerts;
}

export interface AiChatModel extends ModelDates {
  inputModalities?: string[];
  id: string;
  name: string;
  /** Vercel advertises Fast routing on this model in its /v1/models catalog. */
  fast?: boolean;
  /** Provider priority processing is a separate option from Gateway Fast routing. */
  priority?: boolean;
  /** USD per million input tokens, when the gateway or catalog reports a price. */
  inputPerMillion?: number;
  /** USD per million output tokens, when the gateway or catalog reports a price. */
  outputPerMillion?: number;
}

export interface AiChatAttachment {
  path: string;
  folder: boolean;
  selection: string | null;
  /** True when `path` is an absolute file the user dropped, pasted, or chose. */
  absolute?: boolean;
}

/** Commands that run the file open in the editor. */
export interface CodeRunnerSettings {
  /** Language id to the command that runs a file of that language. */
  executorMap: Record<string, string>;
  /** Extension, including the dot, used when the language has no command. */
  executorMapByFileExtension: Record<string, string>;
}

/** Machine profile only. Missing switches are off. A patch inherits omitted fields. */
export interface TabStyle {
  width: number; // Zero sizes tabs to their content.
  showTitle: boolean;
  textSize: number;
  padding: number;
  verticalPadding: number;
}

// Read only when upgrading a vault that predates per-vault tab sizing.
export interface LegacyKnowledgeTabSizes {
  readonly knowledgeFontSize?: number;
  readonly knowledgeHeight?: number;
  readonly knowledgeMaxWidth?: number;
}

export interface AppSettings {
  settingsFolder: string;
  settingsFile: string;
  /** `~/.ce-ade`. Used when `settingsFolder` is blank. */
  defaultSettingsFolder: string;
  shared: boolean;
  warning: string | null;
  projects: Project[];
  machineGuid: string;
  /** Sidebar groups. Missing from a settings file saved before groups existed. */
  projectGroups: ProjectGroup[];
  editor: EditorSettings;
  codeRunner: CodeRunnerSettings;
  agents: AgentSettings;
  removedRepos: string[];
  /** Repository opened most recently. Empty when none has been opened. */
  lastOpenedRepo: string;
  commitVerbosity: CommitVerbosity;
  selectedPrompt: number | null;
  fontZoom: number;
  /** Root font size, in pixels, before the text-size slider scales it. */
  baseFontSize: number;
  theme: string;
  colorMode: "dark" | "light" | "system";
  toolbarLabels: boolean;
  /** `internal` opens links in an editor tab. `default` opens them in the system browser. */
  linkTarget: LinkTarget;
  browserZoom: number;
  devtoolsZoom: number;
  chat: ChatSettings;
  aiChat: AiChatSettings;
  /** Tint each top-level folder and the rows inside it. */
  folderColorBackground: boolean;
  /** Give each top-level folder a different background color. */
  folderColorBackgroundUnique: boolean;
  /** Color the names in each top-level folder. Mutually exclusive with the background tint. */
  folderFontColor: boolean;
  /** Give each top-level folder a different name color. */
  folderFontColorUnique: boolean;
  /** Draw a vertical line beside the children of an expanded folder. */
  folderIndicator: boolean;
  /** Expanding a project in the Projects tree collapses every other project. */
  singleProjectOpen: boolean;
  iconOnlyTabs: boolean;
  /** Reveal hidden tab titles while the pointer or keyboard focus is on the tab. */
  showIconNamesOnHover: boolean;
  tabStyle: TabStyle & LegacyKnowledgeTabSizes;
  backupTimeZone: string;
  /** Default parent folder where new projects are created. */
  defaultProjectsFolder: string;
  /** Height of a row in the projects tree, in pixels. */
  projectsRowHeight: number;
  /** Horizontal inset of a row in the projects tree, in pixels. */
  projectsPadding: number;
  projectsBottomPadding: number;
  /** Text size of a row in the projects tree, in pixels. */
  projectsTextSize: number;
  /** Height of a file row in the explorer sidebar, in pixels. */
  explorerRowHeight: number;
  /** Horizontal inset of a file row in the explorer sidebar, in pixels. */
  explorerPadding: number;
  /** Text size of a file row in the explorer sidebar, in pixels. */
  explorerTextSize: number;
  /** Height of a search result row, in pixels. */
  searchRowHeight: number;
  /** Space between items in a search result row, in pixels. */
  searchSpacing: number;
  /** Text size of a search result row, in pixels. */
  searchTextSize: number;
  skillsRowHeight: number;
  skillsHeaderSize: number;
  skillsDescriptionSize: number;
  /** Text size of the integrated terminal, in pixels. */
  terminalFontSize: number;
  /** Terminal line height as a percent of the font size. 100 is normal spacing. */
  terminalLineHeight: number;
  /** Text size of the bar along the bottom of the window, in pixels. */
  statusBarTextSize: number;
  /** Space between groups of items on the status bar, in pixels. */
  statusBarGroupGap: number;
  /** Space between task items on the status bar, in pixels. */
  statusBarTaskGap: number;
  /** Text size of agent chat messages, in pixels. */
  chatTextSize: number;
  /** Agent chat line height as a percent of the font size. 160 is the relaxed spacing. */
  chatLineHeight: number;
  /** Space between agent chat messages, in pixels. */
  chatMessageGap: number;
  /** Width of the agent chat column, in pixels. */
  chatWidth: number;
  model: string;
  thinking: ThinkingMode;
  /** Agent that writes commit messages. Empty until one is saved, then the default agent is used. */
  commitAgent: string;
  prompts: AiPrompts;
  /**
   * Command id to shortcut override. An empty string removes the shortcut.
   * A missing id uses the built-in shortcut.
   */
  keybindings: Record<string, string>;
}

/** What one AI run did to one note. Paths are relative to the vault, with `/`. */
export interface VaultRunFile {
  path: string;
  kind: "modified" | "created" | "deleted" | "renamed";
  /** The earlier path of a renamed note. */
  from: string | null;
  /** You also saved this note during the run, so undo leaves it alone. */
  yours: boolean;
  undone: boolean;
}

/** One group of AI changes that can be undone together. Kept on this computer, outside the vault. */
export interface VaultRun {
  id: string;
  label: string;
  /** Record ID of the chat that made the changes. */
  chat: string | null;
  startedAt: number;
  /** Null while the run is still going. */
  finishedAt: number | null;
  /** It was recorded after ce-wiki restarted, so it can include your own later edits. */
  late: boolean;
  /** Some files were too large or too many to record. */
  partial: boolean;
  files: VaultRunFile[];
}

export interface VaultUndoResult {
  run: VaultRun;
  /** Notes that were left alone because they changed after the run. */
  skipped: { path: string; reason: string }[];
}

/** Null means the note does not exist at that point. */
export interface VaultRunText {
  before: string | null;
  after: string | null;
  current: string | null;
}

export interface VaultHit {
  path: string;
  title: string;
  heading: string;
  line: number;
  endLine: number;
  snippet: string;
  score: number;
}
export type BrowserSurfaceBounds = { x: number; y: number; width: number; height: number };
