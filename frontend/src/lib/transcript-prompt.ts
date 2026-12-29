
const start = "<!-- ce-wiki-attachments -->";
const end = "<!-- /ce-wiki-attachments -->";

/** Only decode generated user prompts. Assistant replies can quote the same markers. */
export function transcriptPrompt(source: string) {
  let text = source;
  const labels: string[] = [];
  const incomplete = { text: "", labels: ["Message preview incomplete"] };
  const clipped = /(?:…|\.\.\.)\s*$/.test(source);
  // Imported conversations may still contain the provider's complete prompt.
  while (true) {
    if (text.startsWith("Follow these project rules from .ce-ade on every turn.") ||
        text.startsWith("Follow these vault rules from .ce-ade-vault on every turn.") ||
        text.startsWith("Follow these knowledge vault rules from .ce-ade-vault on every turn.")) {
      const boundary = /\n<!-- ce-wiki-(?:tasks|mode) -->|\nSkills from the user\.|\n<!-- \/ce-wiki-rules -->\r?\n+/.exec(text);
      if (!boundary) {
        if (clipped) return incomplete;
        break;
      }
      if (boundary[0].includes("/ce-wiki-rules")) {
        text = text.slice(boundary.index + boundary[0].length);
        continue;
      }
      text = text.slice(boundary.index + 1);
      continue;
    }
    const block = /^<!-- ce-wiki-(security|tasks|mode|plan) -->\r?\n/.exec(text);
    const skills = /^(?:Skills from the user\.|The user invoked these skills for this message\.)[^\n]*\r?\n\s*### /.test(text);
    if (!block && !skills) {
      // Memory and plugin context can precede the generated mode directive.
      const mode = /\n<!-- ce-wiki-mode -->\r?\n/.exec(text);
      if (text !== source && mode && !text.startsWith(start)) {
        text = text.slice(mode.index + 1);
        continue;
      }
      break;
    }
    const name = block?.[1];
    const close = skills ? "<!-- end of skills -->" : name === "mode" || name === "plan"
      ? `<!-- /ce-wiki-${name} -->` : `<!-- end of ce-wiki-${name} -->`;
    const at = text.indexOf(close);
    if (at < 0) {
      if (clipped || /^<!-- ce-wiki-security -->\r?\nSecurity mode:/.test(text)) return incomplete;
      break;
    }
    if (name === "tasks") labels.push("Tasks");
    if (skills && !labels.includes("Skills")) labels.push("Skills");
    text = text.slice(at + close.length).replace(/^[\r\n]+/, "");
    // The request itself can quote a prompt, including the same markers.
    if (name === "mode" && !text.startsWith("<!-- ce-wiki-plan -->")) break;
  }
  while (text.startsWith(start)) {
    const normalized = text.replaceAll("\r\n", "\n");
    const at = normalized.indexOf("\n" + end);
    if (at < 0 && clipped) return incomplete;
    if (at > 0) {
      try {
        const paths: unknown = JSON.parse(normalized.split("\n", 2)[1]);
        if (Array.isArray(paths) && paths.every(path => typeof path === "string")) {
          labels.push(...paths);
          text = normalized.slice(at + end.length + 1).replace(/^\n\n/, "");
          continue;
        }
      } catch {
        // Leave malformed or hand-written blocks visible.
      }
    }
    break;
  }
  return { text, labels };
}
