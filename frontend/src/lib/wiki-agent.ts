import { relativeTo } from "./paths";
import { CITATION_RULES } from "./wiki-context";
import { VAULT_AGENT_SESSION } from "./wiki-vault";

export { VAULT_AGENT_SESSION };

export type WikiSkill = {
  folder: string;
  name: string;
  description: string;
  path: string;
  enabled: boolean;
};

export type WikiRule = {
  name: string;
  path: string;
  text: string;
};

export type WikiChatItem =
  | { kind: "user"; id: string; text: string }
  | { kind: "message"; id: string; text: string }
  | { kind: "thought"; id: string; text: string }
  | { kind: "tool"; id: string; title: string; status: string; detail?: string }
  | { kind: "error"; id: string; text: string }
  /** The notes one turn changed, with undo. */
  | { kind: "receipt"; id: string; runId: string };

export function parseSkillMarkdown(text: string, folder: string, path: string): WikiSkill {
  const source = text.replace(/^\uFEFF/, "");
  let name = folder.split("/").pop() || folder;
  let description = "";
  let enabled = true;
  if (source.startsWith("---")) {
    const end = source.indexOf("\n---", 3);
    const header = end >= 0 ? source.slice(3, end) : "";
    for (const line of header.split(/\r?\n/)) {
      const match = /^(name|description|enabled)\s*:\s*(.*)$/.exec(line.trim());
      if (!match) continue;
      const value = match[2].trim().replace(/^["']|["']$/g, "");
      if (match[1] === "name" && value) name = value;
      if (match[1] === "description") description = value;
      if (match[1] === "enabled") enabled = !/^(false|no|off|0)$/i.test(value);
    }
  }
  return { folder, name, description, path, enabled };
}

export function skillsCatalogPrompt(skills: readonly WikiSkill[]) {
  const sent = skills.filter(skill => skill.enabled);
  if (!sent.length) return "";
  const blocks = sent.map(skill => [`### ${skill.name}`, skill.description || "No description.", `SKILL.md: ${skill.path}`].join("\n"));
  return `Skills from the user. Each one is a folder with a SKILL.md. When a skill's description fits the task, read its SKILL.md first, then read other files in that folder only as needed.\n\n${blocks.join("\n\n")}\n\n<!-- end of skills -->`;
}

const SKILL_BODY_LIMIT = 12000;

/** Full text of the skills named in the message. `body` is null when SKILL.md could not be read. */
export function invokedSkillsPrompt(skills: readonly { skill: WikiSkill; body: string | null }[]) {
  if (!skills.length) return "";
  const blocks = skills.map(({ skill, body }) => {
    if (body == null) return `### ${skill.name}\nRead ${skill.path} and follow it.`;
    const text = body.length > SKILL_BODY_LIMIT ? `${body.slice(0, SKILL_BODY_LIMIT)}\n\n(SKILL.md is longer. Read the rest at ${skill.path}.)` : body;
    return `### ${skill.name}\nFolder: ${skill.path.replace(/[\\/]SKILL\.md$/i, "")}\n${text.trim()}`;
  });
  return `The user invoked these skills for this message. Follow them. Read other files in a skill's folder when its instructions point to them.\n\n${blocks.join("\n\n")}\n\n<!-- end of skills -->`;
}

/** `context` describes the open note, its selection and tags. It is built within a size limit by `noteContextPrompt`. */
export function writingDirective(input: { root: string; context?: string; files: readonly string[] }) {
  const files = input.files.map(path => relativeTo(input.root, path) ?? path).filter(Boolean);
  const lines = [
    "You are the vault assistant. Help the user write, read, and learn.",
    "Use the available Markdown note tools. Read a file again before you change it.",
    "Keep wiki links, tags, headings, and frontmatter unless the change requires otherwise.",
    "You have no shell or general filesystem access.",
    CITATION_RULES,
    `Vault: ${input.root}`,
  ];
  if (files.length) {
    lines.push("Use vault-relative paths to access attached files and folders. A trailing slash marks a folder.");
    lines.push(`Attached files:\n${files.map(path => `- ${path}`).join("\n")}`);
  }
  // A note that quotes the end marker must not close the hidden part of the prompt early.
  if (input.context) lines.push(input.context.replaceAll("<!-- /ce-wiki-mode -->", "<!-- ce-wiki-mode end -->"));
  return lines.join("\n");
}

export function composeWikiPrompt(input: {
  text: string;
  skills: readonly WikiSkill[];
  root: string;
  context?: string;
  files: readonly string[];
  invoked?: readonly { skill: WikiSkill; body: string | null }[];
}) {
  const skills = [skillsCatalogPrompt(input.skills), invokedSkillsPrompt(input.invoked ?? [])].filter(Boolean).join("\n\n");
  const directive = "<!-- ce-wiki-mode -->\n" + writingDirective(input) + "\n<!-- /ce-wiki-mode -->";
  return [skills, directive, input.text.trim()].filter(Boolean).join("\n\n");
}

export function wikiRulePaths(root: string, notePath: string | null, files: readonly string[]) {
  const paths = new Set<string>();
  if (notePath) paths.add(relativeTo(root, notePath) ?? notePath);
  for (const path of files) paths.add(relativeTo(root, path) ?? path);
  return [...paths];
}

export function appendReply(items: WikiChatItem[], id: string, text: string): WikiChatItem[] {
  const last = items.at(-1);
  if (last?.kind === "message" && last.id === id) {
    return [...items.slice(0, -1), { ...last, text: last.text + text }];
  }
  return [...items, { kind: "message", id, text }];
}
