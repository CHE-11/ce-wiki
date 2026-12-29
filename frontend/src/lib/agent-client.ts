import { invoke } from "@tauri-apps/api/core";
import { isKnowledgeSession } from "./knowledge-vault";
import type { AgentAttachment, AgentPermissionDecision, AgentQuestionAnswer, AgentSession, PromptRequest, RunningAgentTurn, TurnResult } from "../../../types/agents";



/** Chats of the Knowledge workspace, newest first. */
export async function knowledgeSessions(project: string, agent: string) {
  const sessions = await invoke<AgentSession[]>("agent_sessions", { project, agent, includeClosed: false, indexHistory: false });
  return sessions.filter(session => isKnowledgeSession(session.name));
}

export function ensureAgentSession(project: string, agent: string, name: string, simple = false) {
  return invoke<AgentSession>("agent_session_ensure", { project, agent, name, simple });
}

export function setAgentSessionSummary(project: string, agent: string, name: string, recordId: string, summary: string) {
  return invoke<void>("agent_session_summary", { project, agent, name, recordId, summary });
}

/** With `known`, the revision of a transcript that is still held, an unchanged chat answers `{ unchanged: true }` without its entries. */
export function agentSessionHistory(project: string, agent: string, name: string, limit = 50, recordId: string | null = null, known?: string) {
  return invoke<unknown>("agent_session_history", { project, agent, name, limit, recordId, known });
}

/** Why `path` cannot be attached or mentioned, or null when the agent may use it. */
export function agentPathBlocked(project: string, path: string, restricted = false) {
  return invoke<string | null>("agent_path_blocked", { project, path, restricted });
}

/** Copies pasted image or video bytes into a temp file and returns that file. */
export function saveAgentMedia(name: string, mime: string, dataBase64: string) {
  return invoke<AgentAttachment>("save_agent_media", { name, mime, dataBase64 });
}

export function sendAgentPrompt(request: PromptRequest) {
  return invoke<TurnResult>("agent_prompt", { request });
}

/** Turns that ce-wiki's agents kept running while the window was closed or reloading. */
export function runningAgentTurns() {
  return invoke<RunningAgentTurn[]>("agent_running_turns");
}

/** Shows a running turn again from its first event. Resolves when the turn ends. */
export function joinAgentTurn(turnId: string) {
  return invoke<TurnResult>("agent_join", { turnId });
}

export function cancelAgentTurn(project: string, agent: string, session: string, turnId: string | null, cooperativeOnly = false) {
  return invoke<void>("agent_cancel", { project, agent, session, turnId, cooperativeOnly });
}

export function respondAgentPermission(turnId: string | null, requestId: string, allow: boolean, decision: AgentPermissionDecision) {
  return invoke<void>("agent_permission_respond", { turnId, requestId, allow, decision });
}

export function respondAgentQuestion(requestId: string, answers: AgentQuestionAnswer[], cancelled = false, note?: string | null) {
  return invoke<void>("agent_question_respond", { requestId, answers, cancelled, note: note ?? null });
}
