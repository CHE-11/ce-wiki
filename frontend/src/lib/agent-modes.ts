import type {
  AgentPermissionMode,
  ModeDefinition,
  ModeEdge,
  ModeEngine,
  ModeGraph,
  ModeNode, ThinkingMode
} from "../../../types/git";
let readSavedModes: () => ModeDefinition[] = () => [];

export function setModeCatalogReader(reader: () => ModeDefinition[]) {
  readSavedModes = reader;
}

export const BUILTIN_MODE_IDS = ["plan", "agent", "cheap", "jev", "ask", "debug", "swarm", "simple"] as const;
export type BuiltinWorkModeId = typeof BUILTIN_MODE_IDS[number];
export type WorkModeId = string;

const FULL_CONTEXT = { rules: true, skills: true, mcp: true, taskGuidance: true, allModels: false };
const SIMPLE_CONTEXT = { rules: false, skills: false, mcp: false, taskGuidance: false, allModels: false };

const PLAN_DIRECTIVE =
  "Do not edit files or run commands that change anything. Inspect the relevant code and existing tests. Identify concrete files, constraints and dependencies. Break the work into ordered, independently verifiable steps. Include acceptance criteria and specific checks as checklist items. Record assumptions and unresolved decisions. Preserve completed steps on revisions and include new requests without losing earlier requirements. If requirements, scope, or design choices are ambiguous or blocked, call ask_question to clarify with the user and wait for their answers before finalizing the plan. When revising an existing plan or updating findings across steps, emit an updated plan between standalone lines <!-- plan-update --> and <!-- /plan-update --> as soon as new details or scope changes emerge, and end with the complete Markdown plan. Otherwise your final response must be the complete Markdown plan. Start the first line with '# Plan: ' followed by a short title. Use ## Goal, ## Files to change, ## Implementation, ## Risks and ## Verification headings and a Markdown checklist with - [ ] for pending implementation and verification steps. Do not add a preamble, wrap the plan in a code fence or summarize it in chat. For revisions, preserve user edits and return the full updated plan. Stop after the plan.";

const AGENT_DIRECTIVE = [
  "Work on the user's request in this turn, within the granted permissions. Treat attached files and chats as context for the current request.",
  "For a requested change, inspect the relevant code, make the change, and verify it as the project requires. A plan, a list of files, or an offer to do the work later is not a completed change.",
  "Never stop a turn after an intent or progress preamble such as 'I will inspect...' or 'Let me check...' without invoking a tool in the same response; call the tool immediately.",
  "For a question, answer it directly. If the user describes a problem, trace the behavior and explain what the evidence shows. Give exact locations or steps the user can use. Respect requests for explanation or investigation only.",
  "If a search fails or a tool returns partial output, narrow the query or try another permitted approach. Continue until the request is fulfilled or you reach a concrete blocker. Complete any independent work before asking for missing information.",
  "When requirements or design choices are genuinely ambiguous, call ask_question to get aligned with the user before making assumptions.",
].join(" ");

function node(partial: Partial<ModeNode> & Pick<ModeNode, "id" | "kind" | "title">): ModeNode {
  return {
    instruction: "",
    provider: null,
    model: null,
    thinking: null,
    permission: "inherit",
    tools: null,
    isolate: false,
    ...partial,
  };
}

function edge(from: string, to: string, when: ModeEdge["when"] = "always"): ModeEdge {
  return { from, to, when };
}

function turnGraph(instruction: string, permission: ModeNode["permission"] = "inherit"): ModeGraph {
  return {
    nodes: [
      node({ id: "turn", kind: "turn", title: "Turn", instruction, permission }),
      node({ id: "finish", kind: "finish", title: "Reply", instruction: "Give the final response for this turn." }),
    ],
    edges: [edge("turn", "finish")],
  };
}

function cheapGraph(): ModeGraph {
  return {
    nodes: [
      node({ id: "engine", kind: "engine", title: "Cheap engine", engine: "cheap", instruction: "Plan, work with a cheaper model, verify, review, then finalize." }),
      node({ id: "plan", kind: "turn", title: "Planning", isolate: true, instruction: "Plan only. Return JSON with work and checks." }),
      node({ id: "work", kind: "turn", title: "Working", isolate: true, instruction: "Perform only the routine assignment." }),
      node({ id: "verify", kind: "verify", title: "Verifying", isolate: true, permission: "read-project-strict", instruction: "Verify the assignment. Do not edit." }),
      node({ id: "review", kind: "review", title: "Reviewing", isolate: true, permission: "read-project-strict", instruction: "Review actual changes. Return FIX or findings." }),
      node({ id: "correct", kind: "turn", title: "Correcting", isolate: true, instruction: "Correct only the reviewed issue." }),
      node({ id: "finish", kind: "finish", title: "Finalizing", instruction: "Complete the request within the granted Agent permissions. Respect read-only requests. Inspect relevant evidence, finish and verify requested changes, and report actual results and blockers. Ask for clarification when needed. The app coordinates models. Do not delegate or start other agents." }),
    ],
    edges: [
      edge("engine", "plan"),
      edge("plan", "work"),
      edge("work", "verify"),
      edge("verify", "review"),
      edge("review", "correct", "on-fix"),
      edge("review", "finish", "always"),
      edge("correct", "finish"),
    ],
  };
}

function swarmGraph(): ModeGraph {
  return {
    nodes: [
      node({ id: "engine", kind: "engine", title: "Swarm engine", engine: "swarm", instruction: "Plan, run specialists, then integrate." }),
      node({ id: "planner", kind: "turn", title: "Planner", isolate: true, instruction: "Split the work into specialist assignments." }),
      node({ id: "workers", kind: "parallel", title: "Specialists", isolate: true, instruction: "Complete the assigned files." }),
      node({ id: "join", kind: "join", title: "Collect", instruction: "Wait for specialist evidence." }),
      node({ id: "finish", kind: "finish", title: "Lead", instruction: "You are the Swarm lead. The app manages specialist sessions. Do not spawn additional agents. Review the specialist evidence, handle missing assignments, make authorized changes yourself, and verify the integrated result. Report actual checks, failures and remaining limitations." }),
    ],
    edges: [edge("engine", "planner"), edge("planner", "workers"), edge("workers", "join"), edge("join", "finish")],
  };
}

function builtin(
  id: BuiltinWorkModeId,
  label: string,
  hint: string,
  instruction: string,
  permission: ModeDefinition["permission"],
  extras: Partial<ModeDefinition> = {},
): ModeDefinition {
  return {
    id,
    label,
    hint,
    builtin: true,
    hidden: false,
    permission,
    context: id === "simple" ? SIMPLE_CONTEXT : FULL_CONTEXT,
    provider: null,
    model: null,
    thinking: null,
    tools: id === "simple" ? [] : null,
    graph: id === "cheap" ? cheapGraph() : id === "swarm" ? swarmGraph() : turnGraph(instruction, permission === "inherit" ? "inherit" : permission),
    slash: id === "plan" || id === "ask" || id === "swarm" || id === "cheap" ? id : undefined,
    ...extras,
  };
}

export const BUILTIN_MODES: readonly ModeDefinition[] = [
  builtin("plan", "Plan", "Research read-only, then review, edit and build a Markdown plan.", PLAN_DIRECTIVE, "read-project-strict"),
  builtin("agent", "Agent", "Carry out the request with the permission mode from Agent settings.", AGENT_DIRECTIVE, "inherit"),
  builtin("cheap", "Cheap", "Use cheaper models for routine work and your selected model for planning, complex decisions and final review.", "Complete the request within the granted Agent permissions. Respect read-only requests. Inspect relevant evidence, finish and verify requested changes, and report actual results and blockers. Ask for clarification when needed. The app coordinates models. Do not delegate or start other agents.", "inherit"),
  builtin("ask", "Ask", "Explain the code. Reads only.", "Answer from the codebase. Read and search only. Do not edit files, do not run commands that change anything, and do not write a patch unless asked.", "read-project-strict"),
  builtin("debug", "Debug", "Investigate with evidence, then make a targeted fix. Uses the permission mode from Agent settings.", "Debug this. State a few hypotheses, add the smallest logging or checks that can distinguish them, and say what to reproduce. After there is runtime evidence, make a targeted fix and remove the temporary instrumentation. Do not guess a fix first.", "inherit"),
  builtin("jev", "Jev", "Send the prompt to TypeSafe Jev. Use a lighter model for routine, low-risk work and keep the selected model otherwise.", "", "inherit", {
    graph: {
      nodes: [
        node({ id: "jev", kind: "jev", title: "Jev router", instruction: "" }),
        node({ id: "finish", kind: "finish", title: "Agent reply", instruction: AGENT_DIRECTIVE }),
      ],
      edges: [edge("jev", "finish")],
    },
  }),
  builtin("simple", "Simple", "Chat or edit files without ce-wiki rules, skills, task guidance or MCP servers.", "", "inherit"),
  builtin("swarm", "Swarm", "Coordinate specialists in parallel. Optionally review code drafts before the lead verifies the changes.", "You are the Swarm lead. The app manages specialist sessions. Do not spawn additional agents. Review the specialist evidence, handle missing assignments, make authorized changes yourself, and verify the integrated result. Report actual checks, failures and remaining limitations.", "inherit"),
];

export function isBuiltinMode(id: string): id is BuiltinWorkModeId {
  return (BUILTIN_MODE_IDS as readonly string[]).includes(id);
}

export function slugModeId(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

export function cloneMode<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function normalizeMode(raw: Partial<ModeDefinition> & { id: string }): ModeDefinition {
  const fallback = BUILTIN_MODES.find((mode) => mode.id === raw.id) ?? BUILTIN_MODES[1];
  const graph = raw.graph?.nodes?.length ? raw.graph : cloneMode(fallback.graph);
  return {
    id: raw.id,
    label: (raw.label ?? fallback.label).trim() || fallback.label,
    hint: raw.hint ?? fallback.hint,
    builtin: isBuiltinMode(raw.id),
    hidden: raw.hidden === true,
    slash: raw.slash?.trim() || undefined,
    permission: raw.permission ?? fallback.permission,
    context: { ...fallback.context, ...raw.context },
    provider: raw.provider ?? null,
    model: raw.model ?? null,
    thinking: (raw.thinking as ThinkingMode | null) ?? null,
    tools: raw.tools === undefined ? fallback.tools : raw.tools,
    graph: {
      nodes: graph.nodes.map((item) => node({ ...item, id: item.id, kind: item.kind, title: item.title || item.id })),
      edges: (graph.edges ?? []).map((item) => edge(item.from, item.to, item.when || "always")),
    },
  };
}

export function mergeCatalog(saved: readonly ModeDefinition[] | null | undefined): ModeDefinition[] {
  const overlays = new Map((saved ?? []).filter((mode) => mode && typeof mode.id === "string").map((mode) => [mode.id, mode]));
  const builtins = BUILTIN_MODES.map((mode) => {
    const overlay = overlays.get(mode.id);
    overlays.delete(mode.id);
    return overlay ? normalizeMode({ ...cloneMode(mode), ...overlay, id: mode.id, builtin: true }) : cloneMode(mode);
  });
  const custom = [...overlays.values()]
    .filter((mode) => !isBuiltinMode(mode.id) && slugModeId(mode.id) === mode.id)
    .map((mode) => normalizeMode({ ...mode, builtin: false }));
  return [...builtins, ...custom];
}

export function savedModes(): ModeDefinition[] {
  try {
    return readSavedModes() ?? [];
  } catch {
    return [];
  }
}

export function allModes(saved: readonly ModeDefinition[] | null | undefined = savedModes()): ModeDefinition[] {
  return mergeCatalog(saved);
}

export function modeOf(value: string | null | undefined, saved?: readonly ModeDefinition[] | null): ModeDefinition {
  const modes = allModes(saved);
  return modes.find((mode) => mode.id === value) ?? modes.find((mode) => mode.id === "agent") ?? cloneMode(BUILTIN_MODES[1]);
}

export function modeDirective(mode: ModeDefinition): string {
  if (engineOf(mode) === "cheap" || engineOf(mode) === "swarm") {
    return (mode.graph.nodes.find((item) => item.kind === "finish")?.instruction || "").trim();
  }
  const turn = mode.graph.nodes.find((item) => item.kind === "turn" && !item.isolate)
    ?? mode.graph.nodes.find((item) => item.kind === "turn");
  return (turn?.instruction || "").trim();
}

export function modePermission(mode: ModeDefinition): AgentPermissionMode | null {
  return mode.permission === "inherit" ? null : mode.permission;
}

export function engineOf(mode: ModeDefinition): ModeEngine {
  if (mode.graph.nodes.some(item => item.kind === "jev")) return "pipeline";
  if (mode.graph.nodes.some((item) => item.kind === "engine" && item.engine === "cheap")) return "cheap";
  if (mode.graph.nodes.some((item) => item.kind === "engine" && item.engine === "swarm")) return "swarm";
  const steps = mode.graph.nodes.filter((item) => ["turn", "route", "parallel", "review", "verify"].includes(item.kind));
  const delegates = Boolean(mode.provider?.trim())
    || steps.some((item) => Boolean(item.provider?.trim() || item.model?.trim() || item.isolate));
  return steps.length > 1 || delegates ? "pipeline" : "turn";
}
