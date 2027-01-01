import { invoke } from "@tauri-apps/api/core";
import type { AgentAttachment } from "../../../types/agents";

/** Why `path` cannot be attached or mentioned, or null when the agent may use it. */
export function agentPathBlocked(project: string, path: string, restricted = false) {
  return invoke<string | null>("agent_path_blocked", { project, path, restricted });
}

/** Copies pasted image or video bytes into a temp file and returns that file. */
export function saveAgentMedia(name: string, mime: string, dataBase64: string) {
  return invoke<AgentAttachment>("save_agent_media", { name, mime, dataBase64 });
}
