import { Channel, invoke } from "@tauri-apps/api/core";
import type { AgentAttachment } from "../../../types/agents";
import type { AgentModelQuote, ThinkingMode, VaultRun } from "../../../types/git";
import type { WikiChatItem } from "./wiki-agent";

export type GatewaySession = { name: string; title: string };
export type GatewayModel = AgentModelQuote & { efforts?: string[] | null; tags?: string[] };
export type Proposal = { kind: "permission"; id: string; title: string; individual: boolean; before: string | null; after: string | null };
type Event = Proposal | { kind: "delta"; id: string; text: string } | { kind: "change"; run: VaultRun; item: WikiChatItem } | Extract<WikiChatItem, { kind: "tool" }>;

export type GatewayPrompt = {
  prompt: string;
  model: string;
  thinking: ThinkingMode | null;
  rulePaths: string[];
  attachments: AgentAttachment[];
};

export const gatewayStatus = () => invoke<boolean>("gateway_status");
export const saveGatewayKey = (key: string) => invoke<void>("gateway_key_save", { key });
export const clearGatewayKey = () => invoke<void>("gateway_key_clear");
export const gatewayModels = () => invoke<GatewayModel[]>("gateway_models");
export const gatewayChats = (root: string) => invoke<GatewaySession[]>("gateway_chats", { root });
export const gatewayHistory = (root: string, session: string) => invoke<WikiChatItem[]>("gateway_history", { root, session });

export function gatewaySend(request: GatewayPrompt & { root: string; session: string; edits: boolean; text: string; turnId: string }, receive: (event: Event) => void) {
  const events = new Channel<Event>();
  events.onmessage = receive;
  return invoke<WikiChatItem[]>("gateway_send", { request, events });
}

export function gatewayControl(turnId: string, requestId: string, decision: "once" | "allowTurn" | "deny" | "stop") {
  return invoke<void>("gateway_control", { turnId, requestId, decision });
}
