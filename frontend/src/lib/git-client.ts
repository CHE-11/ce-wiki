import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  AgentModelGroup,
  AppSettings,
  CatalogGroupPayload,
  CliOpen,
  ClipboardFilePaths,
  DirEntry,
  DirSearch,
  ExplorerIgnoreEntry,
  ExplorerIgnoreMark,
  RevealInExplorerOptions,
  SessionModelCatalog,
  VaultHit,
  VaultRun,
  VaultRunText,
  VaultUndoResult,
} from "../../../types/git";

export function standaloneDocument(path: string, change?: { previous: string; mtimeMs: number; text: string }) {
  return invoke<import("../../../types/git").StandaloneDocument>("standalone_document", { path, change });
}

export function takeCliOpen() {
  return invoke<CliOpen[]>("take_cli_open");
}

export function newWindow() {
  return invoke<void>("new_window");
}

export function explorerIgnoreMarks(project: string, entries: ExplorerIgnoreEntry[], alwaysIgnore: string) {
  return invoke<ExplorerIgnoreMark[]>("explorer_ignore_marks", { project, entries, alwaysIgnore });
}

export function appSettings() {
  return invoke<AppSettings>("app_settings");
}

export const appUpdatesEnabled = !import.meta.env.DEV;

function requireAppUpdates() {
  if (!appUpdatesEnabled) throw new Error("Check for updates from an installed build of ce-wiki.");
  if (!navigator.onLine) throw new Error("You’re offline. Connect to the internet and try again.");
}

export async function checkAppUpdate() {
  requireAppUpdates();
  return invoke<string | null>("check_app_update");
}

export async function installAppUpdate(version: string, onProgress: (percent: number) => void) {
  requireAppUpdates();
  const progress = new Channel<number>();
  progress.onmessage = onProgress;
  try {
    await invoke<void>("install_app_update", { version, progress });
  } finally {
    // A queued progress event must not reopen the dialog after a failed install.
    progress.onmessage = () => {};
  }
}

export function themeCss() {
  return invoke<string>("theme_css");
}

export function patchAppSettings(patch: Partial<Pick<AppSettings, "theme" | "colorMode">>) {
  return invoke<void>("patch_app_settings", { patch });
}

/** Saved UI state for the current ce-wiki profile. */
export function workspaceState() {
  return invoke<Record<string, unknown>>("workspace_state");
}

export function saveWorkspaceState(state: Record<string, unknown>) {
  return invoke<void>("save_workspace_state", { state });
}

export async function listAgentModels(refresh = false): Promise<AgentModelGroup[]> {
  const groups = await invoke<CatalogGroupPayload[]>("list_agent_models", { refresh });
  return groups.map(group => ({
    agent: group.agent,
    models: group.models.map(row => ({
      ...row,
      inputPerMillion: row.inputPerMillion ?? Number.NaN,
      outputPerMillion: row.outputPerMillion ?? Number.NaN,
    })),
  }));
}

let pendingAdvertisedModels: Promise<SessionModelCatalog[]> | null = null;

export function agentAdvertisedModels() {
  return pendingAdvertisedModels ??= invoke<SessionModelCatalog[]>("agent_advertised_models")
    .finally(() => { pendingAdvertisedModels = null; });
}

/** Starts the agent in a temp folder and returns the models it advertises. Takes seconds; npx adapters can take longer. */
export function probeAgentModels(agent: string) {
  return invoke<SessionModelCatalog>("probe_agent_models", { agent });
}

/** Brings the vault's local search index up to date. `paths` are the changed files; leave them out to check the whole vault. */
export function vaultIndexUpdate(root: string, paths: string[] | null) {
  return invoke<number>("vault_index_update", { root, paths });
}

export function vaultSearch(root: string, query: string, current: string | null, limit = 50) {
  return invoke<VaultHit[]>("vault_search", { root, query, current, limit });
}

/** Remembers the vault's notes before an AI run, so its changes can be undone. */
export function vaultRunBegin(root: string, id: string, label: string, chat: string | null) {
  return invoke<void>("vault_run_begin", { root, id, label, chat });
}

/** Records what changed since the run began. Null when no run with this ID was started. */
export function vaultRunFinish(root: string, id: string, late: boolean) {
  return invoke<VaultRun | null>("vault_run_finish", { root, id, late });
}

/** Marks notes you saved while a run is going, so undoing the run keeps them. */
export function vaultRunMark(root: string, paths: string[]) {
  return invoke<void>("vault_run_mark", { root, paths });
}

/** Undoes a whole run, or only `paths`. A note that changed since the run is left alone. */
export function vaultRunUndo(root: string, id: string, paths: string[] | null = null) {
  return invoke<VaultUndoResult>("vault_run_undo", { root, id, paths });
}

/** Newest first. */
export function vaultRunList(root: string) {
  return invoke<VaultRun[]>("vault_run_list", { root });
}

export function vaultRunText(root: string, id: string, path: string) {
  return invoke<VaultRunText>("vault_run_text", { root, id, path });
}

export function revealInExplorer(path: string, options?: RevealInExplorerOptions) {
  return invoke<void>("reveal_in_explorer", { path, openFolder: options?.openFolder });
}

export function copyFilePaths(paths: ClipboardFilePaths) {
  return invoke<void>("copy_file_paths", { paths });
}

export function clipboardFilePaths() {
  return invoke<ClipboardFilePaths>("clipboard_file_paths");
}

export function listDirectory(repo: string, path: string) {
  return invoke<DirEntry[]>("list_directory", { repo, path });
}

export function searchDirectory(repo: string, query: string) {
  return invoke<DirSearch>("search_directory", { repo, query });
}

export function revealChange(repo: string, path: string) {
  return invoke<void>("reveal_change", { repo, path });
}

export function openChange(repo: string, path: string, mode: "default") {
  return invoke<void>("open_change", { repo, path, mode });
}
