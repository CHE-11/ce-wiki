/** A piece of editor context the user attached to the next agent prompt. */
export type AgentContext = {
  id: string;
  /** Project-relative path. A page element uses the page URL. */
  path: string;
  startLine: number | null;
  endLine: number | null;
  /** The selected text. Null attaches the whole file or folder by path. */
  text: string | null;
  language: string;
  /** Diagnostics reported on the attached lines when the context was captured. */
  diagnostics?: string[];
  /** The path is a directory. The prompt mentions it with a trailing slash. */
  folder?: boolean;
  /** Set when this chip is an element from the editor browser. */
  page?: { url: string; title: string; selector: string; name: string };
  /** Set when this chip is an open agent chat. `text` holds the transcript sent with the prompt. */
  chat?: { agent: string; session: string; title: string; project?: string; recordId?: string; mention?: boolean; savedId?: string };
};

export function pathMentionToken(path: string, folder = false) {
  const label = path.replace(/[\\/]+$/, "") + (folder ? "/" : "");
  return /[\s@"]/.test(label) ? JSON.stringify(label) : label;
}

export function insertMentionTokens(text: string, caret: number, tokens: string[]) {
  const before = text.slice(0, caret);
  const after = text.slice(caret);
  const prefix = /\S$/.test(before) ? " " : "";
  const head = before + prefix + tokens.map((token) => "@" + token).join(" ");
  const gap = after.startsWith(" ") ? "" : " ";
  return { text: head + gap + after, caret: head.length + 1 };
}
