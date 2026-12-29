import { Copy, FilePlus2, MessageSquarePlus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentAttachment, AgentPermissionDecision, AgentQuestionAnswer, AgentSession } from "../../../../types/agents";
import { antigravityBaseModel, antigravityEffort, clampThinking, defaultThinking, offeredThinking, rejectsImages } from "@/lib/agent-models";
import { agentPathBlocked, vaultSessions } from "@/lib/agent-client";
import { mediaFromPath, mediaInfo } from "@/lib/agent-media";
import { listDirectory } from "@/lib/git-client";
import { composeWikiPrompt, VAULT_AGENT_SESSION, wikiRulePaths, parseSkillMarkdown, type WikiChatItem, type WikiRule, type WikiSkill } from "@/lib/wiki-agent";
import { answerNote, mentionedTags, noteContextPrompt, tagContextPrompt } from "@/lib/wiki-context";
import { wikiEditor } from "@/lib/wiki-editors";
import { tagIndex, type VaultNote } from "@/lib/wiki-index";
import { mentionedWikiPaths, mentionedWikiSkills, pathsNamed, type WikiPath } from "@/lib/wiki-mentions";
import { VAULT_RULES_DIR, VAULT_SKILLS_DIR } from "@/lib/wiki-vault";
import { ymd } from "@/lib/wiki-templates";
import { aliasIndex, slashPath, wikiResolver } from "@/lib/wiki-links";
import { fileName, filePath, isAbsolutePath, joinPath, relativeTo } from "@/lib/paths";
import { vaultMentionSearch } from "@/lib/wiki-path-search";
import { indexProject, readTextFile, statPath } from "@/lib/workbench-client";
import { currentAgentPermissions, useSettings } from "@/lib/stores/settings";
import { useAgentCatalog } from "@/lib/stores/agent-catalog";
import { answerWikiPermission, answerWikiQuestion, wikiChatKey, openWikiChat, reportWikiError, sendWikiTurn, setWikiThinking, stopWikiTurn, useWikiAi, type WikiTarget } from "@/lib/stores/wiki-ai";
import { cn } from "@/lib/cn";
import { MentionText } from "../Agent/MentionChip";
import { useChatProviders } from "../Agent/useChatProviders";
import { ChatControls, type WikiAccess } from "./ChatControls";
import { useAgentComposerModels } from "../Agent/useAgentComposerModels";
import { ChatAnswer, type VaultLinks } from "./ChatAnswer";
import { ChatComposer } from "./ChatComposer";
import { RunReceipt } from "./RunReceipt";
import { useNoteSelection } from "./useNoteSelection";

/** A question sent from another part of the workspace. Empty text only focuses the message box. */
export type WikiAsk = { text: string; nonce: number };

type Props = {
  root: string;
  width?: number;
  embedded?: boolean;
  visible: boolean;
  paneId: string;
  notePath: string | null;
  noteText: string | null;
  notes: VaultNote[];
  /** Vault-relative paths of the open tabs. */
  openPaths: string[];
  agent: string;
  model: string;
  session: string;
  contextLimit: number;
  ask: WikiAsk | null;
  onAgent: (agent: string) => void;
  onModel: (model: string) => void;
  onSession: (session: string) => void;
  onClose: () => void;
  onBeforeSend: () => Promise<void>;
  onEdited: (paths: string[]) => void;
  onOpen: (path: string, heading?: string) => void;
  onSaveNote: (title: string, text: string) => void;
};

const iconButton = "inline-flex size-6 items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline focus-visible:outline-sky-400";
const EMPTY: WikiChatItem[] = [];

async function listFolder(root: string, folder: string) {
  try {
    return await listDirectory(root, folder);
  } catch {
    return [];
  }
}

async function listSkills(root: string): Promise<WikiSkill[]> {
  const found: WikiSkill[] = [];
  async function walk(folder: string) {
    const entries = await listFolder(root, folder);
    const skillFile = entries.find(entry => entry.kind !== "folder" && entry.name === "SKILL.md");
    if (skillFile && folder !== VAULT_SKILLS_DIR) {
      const relative = slashPath(skillFile.relativePath || folder + "/SKILL.md");
      const skillPath = joinPath(root, relative);
      try {
        const file = await readTextFile(root, relative);
        found.push(parseSkillMarkdown(file.text, folder.slice(VAULT_SKILLS_DIR.length + 1), skillPath));
      } catch {
        found.push({ folder: folder.slice(VAULT_SKILLS_DIR.length + 1), name: folder.split("/").pop() || folder, description: "", path: skillPath, enabled: true });
      }
    }
    for (const entry of entries) {
      if (entry.kind !== "folder") continue;
      await walk(slashPath(entry.relativePath || folder + "/" + entry.name));
    }
  }
  await walk(VAULT_SKILLS_DIR);
  return found.sort((left, right) => left.name.localeCompare(right.name));
}

async function listRules(root: string): Promise<WikiRule[]> {
  const entries = await listFolder(root, VAULT_RULES_DIR);
  const rules: WikiRule[] = [];
  for (const entry of entries) {
    if (entry.kind === "folder" || !/\.mdc$/i.test(entry.name)) continue;
    const relative = slashPath(entry.relativePath || VAULT_RULES_DIR + "/" + entry.name);
    try {
      const file = await readTextFile(root, relative);
      if (file.text.trim()) rules.push({ name: entry.name, path: relative, text: file.text });
    } catch {
      /* A missing rule is left out of the list. */
    }
  }
  return rules.sort((left, right) => Number(left.name !== "rules.mdc") - Number(right.name !== "rules.mdc") || left.name.localeCompare(right.name));
}

/** Finds a mentioned path, or the vault items with that name. `@today` finds `Daily/today.md`. */
async function locate(root: string, item: WikiPath): Promise<WikiPath[]> {
  // A path outside the vault cannot be checked here.
  if (isAbsolutePath(item.path) && relativeTo(root, item.path) === null) return [item];
  const relative = relativeTo(root, item.path) ?? item.path;
  // A typed name can end with the sentence's punctuation.
  const names = [...new Set([relative, relative.replace(/[.,;:!?)\]]+$/, "")])].filter(Boolean);
  for (const path of names) {
    const stat = await statPath(root, path).catch(() => null);
    if (stat?.exists) {
      const blocked = await agentPathBlocked(root, path);
      if (blocked) throw new Error(blocked);
      return [{ path, folder: stat.folder }];
    }
  }
  await indexProject(root);
  for (const path of names) {
    const hits = await vaultMentionSearch(root, path, item.folder ? "folders" : "all", 50, []);
    const named = pathsNamed({ path, folder: item.folder }, hits);
    if (named.length) return named;
  }
  // Nothing has this name, so "@someone" stays plain text.
  return [];
}

/** Reads what the message names: skills in full, files by path, and images as attachments. */
async function resolveMentions(root: string, text: string, skills: WikiSkill[]) {
  const invoked = await Promise.all(mentionedWikiSkills(text, skills).map(async skill => {
    const body = await readTextFile(root, relativeTo(root, skill.path) ?? skill.path).then(file => file.text, () => null);
    return { skill, body };
  }));
  const files: string[] = [];
  const folders: string[] = [];
  const attachments: AgentAttachment[] = [];
  const errors: string[] = [];
  const located = await Promise.all(mentionedWikiPaths(text).map(item => locate(root, item).catch(reason => {
    // A failed lookup should not stop the message.
    errors.push(`Could not look up ${item.path}. ${String(reason)}`);
    return [];
  })));
  const paths = new Map(located.flat().map(item => [filePath(root, item.path), item.folder]));
  for (const [path, folder] of paths) {
    if (folder) folders.push(path);
    else if (mediaInfo(path)) {
      const result = await mediaFromPath(root, path);
      if ("error" in result) errors.push(result.error);
      else attachments.push({ name: result.media.name, mime: result.media.mime, kind: result.media.kind, path: result.media.path });
    } else files.push(path);
  }
  return { invoked, files, folders, attachments, errors };
}

/** The last reply before the next message, or before a turn's receipt. Only it can be saved as a note. */
function isFinalReply(items: WikiChatItem[], index: number) {
  if (items[index].kind !== "message") return false;
  for (const item of items.slice(index + 1)) {
    if (item.kind === "user") return true;
    if (item.kind === "message") return false;
  }
  return true;
}

function Chip({ id, label, title, onRemove }: { id: string; label: string; title: string; onRemove: () => void }) {
  return (
    <span id={id} title={title} className="inline-flex h-5 min-w-0 max-w-full items-center gap-1 rounded bg-zinc-800 pr-0.5 pl-1.5 text-[11px] text-zinc-300">
      <span id={id + "-label"} className="truncate">{label}</span>
      <button id={id + "-remove"} type="button" aria-label={"Do not include " + label} className="rounded p-0.5 text-zinc-500 hover:text-zinc-100 focus-visible:outline focus-visible:outline-sky-400" onClick={onRemove}><X id={id + "-remove-icon"} size={10} /></button>
    </span>
  );
}

export function ChatPanel({ root, width, embedded = false, visible, paneId, notePath, noteText, notes, openPaths, agent, model, session, contextLimit, ask, onAgent, onModel, onSession, onClose, onBeforeSend, onEdited, onOpen, onSaveNote }: Props) {
  const { agents, labelOf } = useChatProviders();
  const defaultAgent = useSettings(state => state.agents.defaultAgent);
  const timeoutSecs = useSettings(state => state.agents.timeoutSecs);
  const selected = agents.includes(agent) ? agent : agents.includes(defaultAgent) ? defaultAgent : agents[0] ?? "codex";
  const { catalog, modelsLoading, resolve } = useAgentComposerModels(selected);
  const chosenModel = resolve(model);
  const noImages = rejectsImages(chosenModel, catalog);
  const target = useMemo<WikiTarget>(() => ({ root, agent: selected, session }), [root, selected, session]);
  const chat = useWikiAi(state => state.chats[wikiChatKey(target)]);
  const advertised = useAgentCatalog(state => state.advertised);
  const offered = offeredThinking(advertised, selected, chosenModel);
  const preferred = useSettings(state => defaultThinking(state.agents, selected, chosenModel));
  const legacy = model !== chosenModel && antigravityBaseModel(model) === chosenModel ? antigravityEffort(model) : null;
  const saved = clampThinking(legacy ?? preferred, offered);
  const override = clampThinking(chat?.thinking?.model === chosenModel ? chat.thinking.level : null, offered);
  const runs = useWikiAi(state => state.runs);
  const items = chat?.items ?? EMPTY;
  const running = Boolean(chat?.turnId);
  const permission = chat?.permissions[0] ?? null;
  const question = chat?.questions[0] ?? null;
  const setError = useCallback((message: string) => reportWikiError(target, message), [target]);
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  const [skills, setSkills] = useState<WikiSkill[]>([]);
  const [rules, setRules] = useState<WikiRule[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [access, setAccess] = useState<WikiAccess>("edit-project-ask");
  const [tags, setTags] = useState<string[]>([]);
  /** Context the user removed. It comes back with another note or selection. */
  const [noteOff, setNoteOff] = useState<string | null>(null);
  const [selectionOff, setSelectionOff] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const asked = useRef(ask?.nonce ?? 0);

  const relativeNote = notePath ? relativeTo(root, notePath) : null;
  const selection = useNoteSelection(paneId, notePath ?? "", noteText ?? "");
  const includeNote = Boolean(notePath && noteOff !== notePath);
  const includeSelection = Boolean(selection && selectionOff !== selection.text);
  const tagged = useMemo(() => new Map(tagIndex(notes)), [notes]);

  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  const links = useMemo<VaultLinks>(() => {
    const find = wikiResolver(notes.map(note => note.path), aliasIndex(notes));
    const byPath = new Map(notes.map(note => [note.path, note]));
    return {
      resolve: name => name.trim() ? find("", name) : null,
      headings: path => byPath.get(path)?.headings.map(heading => heading.text) ?? [],
      open: (path, heading) => openRef.current(byPath.get(path)?.absolute ?? joinPath(root, path), heading || undefined),
    };
  }, [notes, root]);

  useEffect(() => {
    if (!agent && selected) onAgent(selected);
  }, [agent, selected, onAgent]);

  // A turn can add rules or skills, and it changes the order of the chats.
  useEffect(() => {
    if (!visible || !root || running) return;
    let current = true;
    void Promise.all([listSkills(root), listRules(root)]).then(([nextSkills, nextRules]) => {
      if (!current) return;
      setSkills(nextSkills);
      setRules(nextRules);
    }).catch(reason => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [visible, root, running, setError]);

  useEffect(() => {
    if (!visible || !root) return;
    let current = true;
    void openWikiChat(target)
      .then(() => vaultSessions(root, selected))
      .then(rows => { if (current) setSessions(rows); })
      .catch(reason => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [visible, root, selected, target, running, setError]);

  useEffect(() => { setAnswers({}); }, [question?.requestId]);

  useEffect(() => {
    if (follow.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [items, running, permission, question]);

  const included = useMemo(() => skills.filter(skill => skill.enabled).map(skill => skill.name), [skills]);

  /** `question` only reads, whatever the access setting says. */
  async function send(text: string, questionOnly = false) {
    if (!text || !root) return;
    if (running) {
      setError("Wait for this reply, or stop it first.");
      return;
    }
    follow.current = true;
    const mode = questionOnly ? "read-project-strict" : access;
    const caret = notePath ? wikiEditor(paneId, notePath)?.caret() ?? null : null;
    const context = [
      includeNote && noteText !== null ? noteContextPrompt({ path: relativeNote ?? notePath!, text: noteText, selection: includeSelection ? selection : null, caret }, text, contextLimit) : "",
      ...[...new Set([...tags, ...mentionedTags(text, [...tagged.keys()])])].map(tag => tagContextPrompt(tag, tagged.get(tag) ?? [])),
    ].filter(Boolean).join("\n\n");
    await sendWikiTurn(target, {
      text,
      edits: mode === "edit-project-ask",
      prepare: async () => {
        await onBeforeSend();
        const permissions = await currentAgentPermissions();
        const named = await resolveMentions(root, text, skills);
        if (noImages && named.attachments.some(item => item.kind === "image")) {
          throw new Error(`Images not accepted by ${chosenModel}. Remove image mentions or switch models.`);
        }
        if (named.errors.length) setError(named.errors.join("\n"));
        const files = [...new Set([
          ...(includeNote && notePath ? [notePath] : []),
          ...named.files,
          ...named.folders.map(path => path + "/"),
        ])];
        return {
          prompt: composeWikiPrompt({ text, skills, root, context, files, invoked: named.invoked }),
          rulePaths: wikiRulePaths(root, null, files),
          permissionMode: mode,
          policyJson: permissions.policyJson,
          alwaysAsk: permissions.alwaysAsk,
          policyOverride: null,
          model: chosenModel || null,
          thinking: override ?? saved,
          timeoutSecs,
          attachments: named.attachments,
          workMode: "agent",
        };
      },
    });
  }

  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (!ask || !visible || ask.nonce === asked.current) return;
    asked.current = ask.nonce;
    if (ask.text) void sendRef.current(ask.text, true);
    else document.getElementById("wiki-chat-input")?.focus();
  }, [ask, visible]);

  function fresh() {
    // An empty chat is already new.
    if (items.length) onSession(VAULT_AGENT_SESSION + "-" + Date.now().toString(36));
    document.getElementById("wiki-chat-input")?.focus();
  }

  function answerPermission(allow: boolean, decision: AgentPermissionDecision) {
    if (permission) void answerWikiPermission(target, permission, allow, decision);
  }

  function answerQuestion(cancelled: boolean) {
    if (!question) return;
    const payload: AgentQuestionAnswer[] = question.questions.map(item => ({
      id: item.id,
      question: item.question,
      selected: answers[item.id] ? [answers[item.id]] : [],
      other: answers[item.id] && !item.options.some(option => option.label === answers[item.id]) ? answers[item.id] : null,
    }));
    void answerWikiQuestion(target, question, payload, cancelled);
  }

  function saveAnswer(index: number) {
    const item = items[index];
    if (item.kind !== "message") return;
    const asked = items.slice(0, index).reverse().find(row => row.kind === "user");
    const note = answerNote(asked?.kind === "user" ? asked.text : "", item.text, ymd());
    onSaveNote(note.title, note.text);
  }

  const listed = sessions.filter(row => !row.empty && row.name !== session);
  const currentRow = sessions.find(row => row.name === session);
  const titleOf = (row: AgentSession | undefined) => row?.title || row?.requestSummary || "New chat";

  return (
    <aside
      id="wiki-chat"
      data-agent-composer=""
      aria-label="Wiki chat"
      style={embedded ? undefined : { width }}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden bg-chrome",
        embedded ? "min-h-0 flex-1" : "shrink-0 border-l border-zinc-800",
      )}
    >
      <div id="wiki-chat-header" className="flex h-9 items-center gap-1 border-b border-zinc-800 px-2">
        <select id="wiki-chat-list" aria-label="Chat" title={titleOf(currentRow)} className="h-6 min-w-0 flex-1 truncate rounded bg-transparent text-xs text-zinc-200 hover:bg-zinc-800" value={session} onChange={event => onSession(event.target.value)}>
          <option id="wiki-chat-list-current" value={session}>{titleOf(currentRow)}</option>
          {listed.map(row => <option id={"wiki-chat-list-" + row.name} key={row.name} value={row.name}>{titleOf(row)}</option>)}
        </select>
        <button id="wiki-chat-new" type="button" title="New chat" aria-label="New chat" className={iconButton} onClick={fresh}>
          <MessageSquarePlus id="wiki-chat-new-icon" size={14} />
        </button>
        <button id="wiki-chat-close" type="button" title="Close chat" aria-label="Close chat" className={iconButton} onClick={onClose}>
          <X id="wiki-chat-close-icon" size={14} />
        </button>
      </div>
      <p id="wiki-chat-includes" className="border-b border-zinc-800 px-2 py-1 truncate text-[11px] text-zinc-500" title={[...rules.map(rule => rule.name), ...included].join(", ")}>
        {rules.length} rule{rules.length === 1 ? "" : "s"} · {included.length} skill{included.length === 1 ? "" : "s"}
        {rules[0] ? <> · <button id="wiki-chat-open-rules" type="button" className="text-zinc-400 hover:text-zinc-200" onClick={() => onOpen(joinPath(root, rules[0].path))}>{rules[0].name}</button></> : null}
      </p>
      <div id="wiki-chat-log" ref={log} className="min-h-0 flex-1 overflow-y-auto px-2 py-2" onScroll={event => {
        const node = event.currentTarget;
        follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
      }}>
        {items.length === 0 && (
          <div id="wiki-chat-empty" className="flex flex-col gap-2 px-1 text-xs text-zinc-500">
            <p id="wiki-chat-empty-ask">Ask a question about your notes, or ask for a draft. Answers link to the notes they use.</p>
            <p id="wiki-chat-empty-privacy">Search runs on this device. Passages the agent reads are sent to {labelOf(selected)}.</p>
          </div>
        )}
        {items.map((item, index) => (
          <div id={"wiki-chat-item-" + item.id} key={item.id} className={cn("mb-2 text-xs", item.kind === "user" ? "text-zinc-100" : "text-zinc-300")}>
            {item.kind === "user" && <p id={"wiki-chat-user-" + item.id} className="ml-auto w-fit max-w-[80%] whitespace-pre-wrap rounded-xl rounded-br-sm bg-zinc-800/80 px-2 py-1.5 [overflow-wrap:anywhere]"><MentionText id={"wiki-chat-user-text-" + item.id} text={item.text} /></p>}
            {item.kind === "message" && <ChatAnswer id={"wiki-chat-message-" + item.id} text={item.text} links={links} onError={setError} />}
            {isFinalReply(items, index) && !(running && index >= items.map(row => row.kind).lastIndexOf("user")) && item.kind === "message" && (
              <div id={"wiki-chat-actions-" + item.id} className="mt-1 flex gap-0.5">
                <button id={"wiki-chat-copy-" + item.id} type="button" title="Copy" aria-label="Copy answer" className={iconButton} onClick={() => void navigator.clipboard.writeText(item.text).catch(reason => setError(String(reason)))}><Copy id={"wiki-chat-copy-icon-" + item.id} size={12} /></button>
                <button id={"wiki-chat-save-" + item.id} type="button" title="Save answer as note" aria-label="Save answer as note" className={iconButton} onClick={() => saveAnswer(index)}><FilePlus2 id={"wiki-chat-save-icon-" + item.id} size={12} /></button>
              </div>
            )}
            {item.kind === "receipt" && runs[item.runId] && <RunReceipt id={"wiki-chat-receipt-" + item.runId} root={root} run={runs[item.runId]} onOpen={onOpen} onChanged={onEdited} />}
            {item.kind === "thought" && <p id={"wiki-chat-thought-" + item.id} className="whitespace-pre-wrap text-zinc-500">{item.text}</p>}
            {item.kind === "tool" && <p id={"wiki-chat-tool-" + item.id} className="truncate text-zinc-400">{item.title} · {item.status}</p>}
            {item.kind === "error" && <p id={"wiki-chat-error-" + item.id} className="whitespace-pre-wrap text-amber-200">{item.text}</p>}
          </div>
        ))}
        {running && !permission && !question && <p id="wiki-chat-running" role="status" className="text-[11px] text-zinc-500">{chat?.cancelling ? "Stopping…" : "Working…"}</p>}
      </div>
      {permission && (
        <div id="wiki-chat-permission" className="border-t border-zinc-800 px-2 py-2 text-xs text-zinc-200">
          <p id="wiki-chat-permission-text">{permission.toolCall?.title || permission.prompt || "Allow this action?"}</p>
          <div id="wiki-chat-permission-actions" className="mt-1.5 flex flex-wrap gap-1">
            <button id="wiki-chat-allow" type="button" className="rounded bg-zinc-100 px-2 py-0.5 text-zinc-900" onClick={() => answerPermission(true, "once")}>Allow once</button>
            <button id="wiki-chat-allow-turn" type="button" className="rounded px-2 py-0.5 text-zinc-300 hover:bg-zinc-800" onClick={() => answerPermission(true, "allowTurn")}>Allow this turn</button>
            <button id="wiki-chat-deny" type="button" className="rounded px-2 py-0.5 text-zinc-300 hover:bg-zinc-800" onClick={() => answerPermission(false, "deny")}>Deny</button>
          </div>
        </div>
      )}
      {question && (
        <div id="wiki-chat-question" className="border-t border-zinc-800 px-2 py-2 text-xs text-zinc-200">
          {question.questions.map(item => (
            <div id={"wiki-chat-question-" + item.id} key={item.id} className="mb-2">
              <p id={"wiki-chat-question-text-" + item.id}>{item.question}</p>
              <div id={"wiki-chat-question-options-" + item.id} className="mt-1 flex flex-wrap gap-1">
                {item.options.map(option => (
                  <button id={"wiki-chat-question-option-" + item.id + "-" + option.label} key={option.label} type="button" className={cn("rounded px-2 py-0.5", answers[item.id] === option.label ? "bg-zinc-100 text-zinc-900" : "text-zinc-300 hover:bg-zinc-800")} onClick={() => setAnswers(current => ({ ...current, [item.id]: option.label }))}>{option.label}</button>
                ))}
              </div>
              <input id={"wiki-chat-question-other-" + item.id} className="mt-1 h-7 w-full rounded border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200" value={answers[item.id] ?? ""} onChange={event => setAnswers(current => ({ ...current, [item.id]: event.target.value }))} />
            </div>
          ))}
          <div id="wiki-chat-question-actions" className="flex gap-1">
            <button id="wiki-chat-question-send" type="button" className="rounded bg-zinc-100 px-2 py-0.5 text-zinc-900" onClick={() => answerQuestion(false)}>Answer</button>
            <button id="wiki-chat-question-cancel" type="button" className="rounded px-2 py-0.5 text-zinc-300 hover:bg-zinc-800" onClick={() => answerQuestion(true)}>Cancel</button>
          </div>
        </div>
      )}
      {chat?.error && <p id="wiki-chat-status" role="alert" className="border-t border-zinc-800 px-2 py-1 text-[11px] text-red-300">{chat.error}</p>}
      <div id="wiki-chat-context" aria-label="Included with your message" className="flex shrink-0 flex-wrap items-center gap-1 border-t border-zinc-800 px-2 py-1.5 empty:hidden">
        {includeNote && notePath && <Chip id="wiki-chat-context-note" label={fileName(notePath)} title={relativeNote ?? notePath} onRemove={() => setNoteOff(notePath)} />}
        {includeNote && includeSelection && selection && <Chip id="wiki-chat-context-selection" label={(selection.text.match(/\S+/g)?.length ?? 0) + " selected words"} title={selection.text.slice(0, 300)} onRemove={() => setSelectionOff(selection.text)} />}
        {tags.map(tag => <Chip id={"wiki-chat-context-tag-" + tag} key={tag} label={"#" + tag} title={(tagged.get(tag)?.length ?? 0) + " notes"} onRemove={() => setTags(current => current.filter(item => item !== tag))} />)}
        {noteOff !== null && noteOff === notePath && <button id="wiki-chat-context-add-file" type="button" className="h-5 rounded px-1.5 text-[11px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200" onClick={() => setNoteOff(null)}>Add current file</button>}
      </div>
      <ChatComposer key={root} noImages={noImages ? chosenModel : undefined} root={root} visible={visible} running={running} skills={skills} openPaths={openPaths}
        onSend={text => void send(text)} onStop={() => void stopWikiTurn(target)} onError={setError}>
        <ChatControls key={wikiChatKey(target)} agents={agents} labelOf={labelOf} agent={selected}
          model={chosenModel} catalog={catalog} modelsLoading={modelsLoading} running={running}
          offered={offered} saved={saved} override={override} access={access} onAccess={setAccess}
          onAgent={next => {
            onAgent(next);
            onModel("");
            onSession(VAULT_AGENT_SESSION);
          }}
          onModel={next => {
            if (next !== chosenModel) setWikiThinking(target, chosenModel, null);
            onModel(next);
          }}
          onThinking={level => setWikiThinking(target, chosenModel, level)} />
      </ChatComposer>
    </aside>
  );
}
