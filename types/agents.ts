/** A turn in ce-wiki's agent service that this window can show again. */
export interface RunningAgentTurn {
  turnId: string;
  project: string;
  agent: string;
  session: string;
  recordId: string;
  prompt: string;
  workMode: string | null;
  startedAt: number;
}

export interface AgentSession {
  recordId: string;
  name: string;
  cwd: string;
  closed: boolean;
  lastUsedAt: string | null;
  createdAt?: string | null;
  title: string | null;
  /** Short line for the latest request. Updated on every send. */
  requestSummary: string | null;
  /** Nothing was ever sent. Opening a chat tab already saves a record. */
  empty?: boolean;
}

/** An image or video sent with one agent prompt. */
export interface AgentAttachment {
  name: string;
  mime: string;
  kind: "image" | "video";
  /** Absolute path. Images are read and embedded. Videos are linked. */
  path: string;
}

/** How the user answered an agent permission request. */
export type AgentPermissionDecision = "once" | "deny" | "alwaysProject" | "alwaysAny" | "never" | "allowTurn" | "allowChat";

export interface ChatProject {
  id: string;
  path: string;
  access: "read" | "edit";
}

export interface PromptRequest {
  expectedWorktree?: string;
  /** Edits beside other chats in the same checkout. Off waits for them. */
  shareCheckout?: boolean;
  additionalProjects?: ChatProject[];
  turnId: string;
  project: string;
  agent: string;
  session: string;
  recordId: string | null;
  prompt: string;
  /** File references from this message, before adding generated instructions. */
  rulePaths?: string[];
  permissionMode: string;
  policyJson: string;
  /** Tool names and command heads that require approval even when the mode would allow them. Ignored when `policyOverride` is set. */
  alwaysAsk: string[];
  /** One-turn policy JSON for "Allow and retry". */
  policyOverride: string | null;
  model: string | null;
  /** Reasoning effort. Empty uses the agent's own default. */
  thinking: string | null;
  fast?: boolean;
  timeoutSecs: number;
  attachments: AgentAttachment[];
  workMode?: string | null;
  /** Resolved work-mode policy. Missing keeps the built-in id checks. */
  modeSpec?: import("./git").ModeSpec;
  /** Computer use for this chat. Applies on the next turn. */
  computerUse?: boolean;
  /** Skip later approval asks for this chat. Hard denials still apply. */
  allowAll?: boolean;
}

export type TurnStatus = "done" | "error" | "usage" | "timeout" | "noSession" | "permissionDenied" | "cancelled";

export interface TurnResult {
  turnId: string;
  status: TurnStatus;
  code: number | null;
  stopReason: string | null;
  recordId: string | null;
  message: string | null;
  stderr: string;
  argv: string[];
}

/** One streamed agent event for a turn. */
export interface AgentEvent {
  turnId: string;
  /** ce-wiki's own chat ID. It stays the same when the provider session changes. */
  chatId?: string;
  agent?: string;
  message: AcpMessage;
}

export interface AcpMessage {
  jsonrpc?: string;
  id?: string | number;
  method?: string;
  params?: {
    sessionId?: string;
    update?: AcpUpdate;
    [key: string]: unknown;
  };
  result?: { stopReason?: string; [key: string]: unknown };
  error?: { code?: number; message?: string; data?: unknown };
  _meta?: Record<string, unknown>;
}

export interface AcpContent {
  type: string;
  text?: string;
  [key: string]: unknown;
}

export interface AcpToolLocation {
  path: string;
  line?: number;
}

export interface AcpToolContent {
  type: string;
  content?: AcpContent;
  path?: string;
  oldText?: string | null;
  newText?: string;
  terminalId?: string;
}

export interface AcpPlanEntry {
  content: string;
  priority?: string;
  status?: string;
}

export type AcpUpdate =
  | { sessionUpdate: "ce_wiki_rules"; rules: string[] }
  | { sessionUpdate: "agent_message_chunk" | "agent_thought_chunk" | "user_message_chunk"; content: AcpContent }
  | {
      sessionUpdate: "tool_call" | "tool_call_update";
      toolCallId: string;
      title?: string;
      kind?: string;
      status?: string;
      content?: AcpToolContent[];
      locations?: AcpToolLocation[];
      rawInput?: unknown;
      rawOutput?: unknown;
      _meta?: Record<string, unknown>;
    }
  | { sessionUpdate: "plan"; entries: AcpPlanEntry[] }
  | { sessionUpdate: string; [key: string]: unknown };

export interface AgentQuestionOption {
  label: string;
  description?: string;
  recommended: boolean;
}

export interface AgentQuestionItem {
  id: string;
  question: string;
  options: AgentQuestionOption[];
  multiSelect: boolean;
}

export interface AgentQuestionRequest {
  requestId: string;
  turnId: string | null;
  project: string;
  agent: string | null;
  session: string | null;
  title?: string | null;
  questions: AgentQuestionItem[];
}

export interface AgentQuestionAnswer {
  id: string;
  question: string;
  selected: string[];
  other?: string | null;
}
