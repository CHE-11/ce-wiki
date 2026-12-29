import { create } from "zustand";
import type { AgentSettings, AppSettings, EditorSettings } from "../../../../types/git";
import { DEFAULT_AGENT_ALERTS, normalizeAgentAlerts } from "../agent-alerts";
import { DEFAULT_ALWAYS_ASK, normalizeAlwaysAsk, normalizePermissionMode } from "../agent-security";
import { setModeCatalogReader } from "../agent-modes";
import { appSettings } from "../git-client";

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  fontFamily: "",
  fontSize: 11,
  lineHeight: 0,
  ligatures: false,
  tabSize: 2,
  insertSpaces: true,
  wordWrap: true,
  wrapGlobs: "",
  noWrapGlobs: "",
  completionEnabled: true,
  completionAlwaysIgnore: "",
  completionModel: "",
  completionDelay: 350,
  completionMultiline: true,
  completionTokens: 256,
  foldLevels: [],
  foldSubLevels: false,
  minimap: false,
  lineNumbers: "on",
  renderWhitespace: "selection",
  stickyScroll: true,
  bracketPairs: true,
  autoCloseTag: true,
  autoRenameTag: true,
  autoRenameTagLanguages: "*",
  cursorStyle: "line",
  smoothScrolling: true,
  autoSave: "off",
  autoSaveDelay: 1000,
  formatOnSave: false,
  languageServersEnabled: false,
  languageServers: [],
};

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  defaultAgent: "codex",
  permissionMode: "read-project-strict",
  policyJson: "",
  alwaysAsk: [...DEFAULT_ALWAYS_ASK],
  timeoutSecs: 0,
  codexIdleSecs: 30,
  cacheChatPages: false,
  suggestWorktreeNames: false,
  keepRunning: true,
  worktreeNameModel: "",
  parallelChats: "share",
  approvalAskModel: "",
  approvalAskThinking: "",
  models: {},
  thinking: {},
  hiddenModels: {},
  modelFast: {},
  modelThinking: {},
  enabledAgents: null,
  agentOrder: [],
  autoContinue: false,
  customAgents: [],
  mcpServers: [],
  alerts: DEFAULT_AGENT_ALERTS,
  computerUse: false,
  codeMode: "off",
  chatRuntime: "daemon",
  permissionAllow: [],
  workModes: [],
};

type SettingsStore = {
  settings: AppSettings | null;
  editor: EditorSettings;
  agents: AgentSettings;
  load: () => Promise<AppSettings>;
};

export async function currentAgentPermissions() {
  return useSettings.getState().agents;
}

export const useSettings = create<SettingsStore>((set) => ({
  settings: null,
  editor: DEFAULT_EDITOR_SETTINGS,
  agents: DEFAULT_AGENT_SETTINGS,
  load: async () => {
    const settings = await appSettings();
    set({
      settings,
      editor: { ...DEFAULT_EDITOR_SETTINGS, ...settings.editor },
      agents: {
        ...DEFAULT_AGENT_SETTINGS,
        ...settings.agents,
        permissionMode: normalizePermissionMode(settings.agents.permissionMode),
        codeMode: "off",
        chatRuntime: "daemon",
        computerUse: false,
        models: settings.agents.models ?? {},
        thinking: settings.agents.thinking ?? {},
        hiddenModels: settings.agents.hiddenModels ?? {},
        modelFast: settings.agents.modelFast ?? {},
        modelThinking: settings.agents.modelThinking ?? {},
        enabledAgents: Array.isArray(settings.agents.enabledAgents) ? settings.agents.enabledAgents : null,
        agentOrder: Array.isArray(settings.agents.agentOrder) ? settings.agents.agentOrder : [],
        autoContinue: settings.agents.autoContinue === true,
        customAgents: settings.agents.customAgents ?? [],
        mcpServers: settings.agents.mcpServers ?? [],
        alerts: normalizeAgentAlerts(settings.agents.alerts),
        alwaysAsk: normalizeAlwaysAsk(settings.agents.alwaysAsk),
        permissionAllow: Array.isArray(settings.agents.permissionAllow)
          ? settings.agents.permissionAllow.filter((rule) => rule && typeof rule.key === "string" && rule.key.trim())
          : [],
        workModes: Array.isArray(settings.agents.workModes) ? settings.agents.workModes : [],
        approvalAskModel: typeof settings.agents.approvalAskModel === "string" ? settings.agents.approvalAskModel : "",
        approvalAskThinking: typeof settings.agents.approvalAskThinking === "string" ? settings.agents.approvalAskThinking : "",
      },
    });
    return settings;
  },
}));

setModeCatalogReader(() => useSettings.getState().agents.workModes ?? []);
