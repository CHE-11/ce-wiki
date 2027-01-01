import { create } from "zustand";
import type { ThinkingMode, VaultRun } from "../../../../types/git";
import { gatewayControl, gatewayHistory, gatewaySend, type GatewayPrompt, type Proposal } from "../gateway-client";
import { vaultRunList } from "../git-client";
import { projectKey, sameProject } from "../paths";
import { appendReply, type WikiChatItem } from "../wiki-agent";

export type WikiTarget = { root: string; session: string };
type Chat = WikiTarget & {
  items: WikiChatItem[];
  loaded: boolean;
  error: string;
  turnId?: string;
  thinking?: { model: string; level: ThinkingMode };
  editing?: boolean;
  cancelling?: boolean;
  permission?: Proposal;
};

type Store = { chats: Record<string, Chat>; runs: Record<string, VaultRun> };
export const useWikiAi = create<Store>(() => ({ chats: {}, runs: {} }));

export function wikiChatKey({ root, session }: WikiTarget) {
  return JSON.stringify([projectKey(root), session]);
}

function chatOf(target: WikiTarget): Chat {
  return useWikiAi.getState().chats[wikiChatKey(target)] ?? { ...target, loaded: false, items: [], error: "" };
}

function patch(target: WikiTarget, change: Partial<Chat>) {
  useWikiAi.setState(state => ({ chats: { ...state.chats, [wikiChatKey(target)]: { ...chatOf(target), ...change } } }));
}

export function setWikiThinking(target: WikiTarget, model: string, level: ThinkingMode | null) {
  patch(target, { thinking: level ? { model, level } : undefined });
}

export function rememberVaultRun(run: VaultRun) {
  useWikiAi.setState(state => ({ runs: { ...state.runs, [run.id]: run } }));
}

export async function openWikiChat(target: WikiTarget) {
  if (chatOf(target).loaded || chatOf(target).turnId) return;
  const items = await gatewayHistory(target.root, target.session);
  if (items.some(item => item.kind === "receipt")) {
    for (const run of await vaultRunList(target.root)) rememberVaultRun(run);
  }
  if (!chatOf(target).turnId && !chatOf(target).loaded) patch(target, { loaded: true, items });
}

export function editingChat(root: string) {
  return Object.values(useWikiAi.getState().chats).find(chat => chat.turnId && chat.editing && sameProject(chat.root, root));
}

type Send = {
  text: string;
  edits: boolean;
  prepare: () => Promise<GatewayPrompt>;
  changed: (run: VaultRun) => void;
};

export async function sendWikiTurn(target: WikiTarget, input: Send) {
  const chat = chatOf(target);
  if (chat.turnId || target.session.startsWith("legacy-")) return;
  if (input.edits && editingChat(target.root)) {
    patch(target, { error: "Another chat is editing this vault. Wait for it or switch to Read." });
    return;
  }
  const turnId = crypto.randomUUID();
  patch(target, { turnId, editing: input.edits, error: "", items: [...chat.items, { kind: "user", id: "user-" + turnId, text: input.text }] });
  try {
    const prompt = await input.prepare();
    if (chatOf(target).cancelling) return;
    const items = await gatewaySend({ ...target, ...prompt, turnId, text: input.text, edits: input.edits }, event => {
      const current = chatOf(target);
      if (current.turnId !== turnId) return;
      if (event.kind === "permission") {
        patch(target, { permission: event });
      } else if (event.kind === "change") {
        rememberVaultRun(event.run);
        patch(target, { items: [...current.items, event.item] });
        input.changed(event.run);
      } else if (event.kind === "delta") {
        patch(target, { items: appendReply(current.items, event.id, event.text) });
      } else {
        patch(target, { permission: undefined, items: [...current.items, event] });
      }
    });
    patch(target, { items, loaded: true });
  } catch (error) {
    patch(target, { error: String(error) });
  } finally {
    patch(target, { turnId: undefined, editing: false, cancelling: false, permission: undefined });
  }
}

export async function stopWikiTurn(target: WikiTarget) {
  const { turnId } = chatOf(target);
  if (!turnId) return;
  patch(target, { cancelling: true });
  await gatewayControl(turnId, "", "stop").catch(reason => patch(target, { cancelling: false, error: String(reason) }));
}

export async function answerWikiPermission(target: WikiTarget, decision: "once" | "allowTurn" | "deny") {
  const { turnId, permission } = chatOf(target);
  if (!turnId || !permission) return;
  patch(target, { permission: undefined });
  await gatewayControl(turnId, permission.id, decision).catch(reason => {
    if (chatOf(target).turnId === turnId) patch(target, { permission, error: String(reason) });
  });
}

export function reportWikiError(target: WikiTarget, error: string) {
  patch(target, { error });
}
