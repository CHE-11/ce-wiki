import type { NoteRange } from "./wiki-editors";
import { isVaultNote, resolveWikiLink, slashPath, splitFrontmatter } from "./wiki-links";
import { mediaInfo } from "./media-types";

/** Wiki paths start at the vault root. Ordinary Markdown URLs are relative to the note. */
export function vaultImagePath(from: string, src: string, wiki: boolean, paths: readonly string[]) {
  let target: string;
  try {
    target = slashPath(wiki ? src : decodeURIComponent(src));
  } catch {
    return null;
  }
  if (!mediaInfo(target) || target.includes(":") || target.startsWith("//")) return null;
  const parts = wiki || target.startsWith("/") ? [] : slashPath(from).split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "..") {
      if (!parts.pop()) return null;
    } else if (part && part !== ".") parts.push(part);
  }
  const path = parts.join("/");
  if (!wiki || path.includes("/") || paths.includes(path)) return path;
  // Newly pasted files can be read directly before the vault index catches up.
  return resolveWikiLink(from, path, paths) ?? path;
}

/** Inline queries and MDX can shift offsets. Match the same occurrence only
 * when the transformation didn't add or remove copies of this image. */
export function imageSourceOffset(original: string, rendered: string, raw: string, start: number) {
  if (!raw) return -1;
  if (original === rendered) return start;
  let found = -1;
  let source = original.indexOf(raw);
  for (let pos = rendered.indexOf(raw); pos !== -1; pos = rendered.indexOf(raw, pos + raw.length)) {
    if (source === -1) return -1;
    if (pos === start) found = source;
    source = original.indexOf(raw, source + raw.length);
  }
  return source === -1 ? found : -1;
}

/** Preserve the label and destination when writing a width, including Markdown titles. */
export function imageToken(raw: string) {
  const wiki = /^!\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]$/.exec(raw);
  const markdown = /^!\[([^\]\n]*)\](\([\s\S]*\))$/.exec(raw);
  if (!wiki && !markdown) return null;
  const label = wiki?.[2] ?? markdown?.[1] ?? "";
  const size = (wiki ? /(?:^|\|)(\d+)(?:x\d+)?$/ : /\|(\d+)(?:x\d+)?$/).exec(label);
  const alt = size ? label.slice(0, size.index) : label;
  return {
    target: wiki?.[1].trim(),
    alt,
    width: size && Number(size[1]) > 0 ? Number(size[1]) : undefined,
    resize(width: number | null) {
      const suffix = width === null ? "" : "|" + Math.max(1, Math.round(width));
      if (wiki) return "![[" + wiki[1] + (alt ? "|" + alt : "") + suffix + "]]";
      return "![" + alt + suffix + "]" + markdown![2];
    },
  };
}

function attachmentLink(path: string, paste: boolean) {
  const media = !!mediaInfo(path);
  // A wiki token cannot represent literal heading, alias or bracket delimiters.
  if (/[#\[\]|\x60<>*]/.test(path)) {
    const url = path.split("/").map(part => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29")).join("/");
    const label = path.replace(/([\\\[\]*_\x60<>])/g, "\\$1");
    return (media ? "!" : "") + "[" + label + "](/" + url + ")";
  }
  return (media || (paste && isVaultNote(path)) ? "!" : "") + "[[" + path + "]]";
}

export function attachmentInsertion(text: string, range: NoteRange | null, paths: string[], mode: "paste" | "drop" = "paste") {
  const start = Math.max(range?.start ?? text.length, splitFrontmatter(text)?.end ?? 0);
  const end = mode === "drop" ? start : Math.max(start, range?.end ?? start);
  const links = paths.map(path => attachmentLink(path, mode === "paste"));
  const before = text.slice(0, start);
  const after = text.slice(end);
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const gap = newline + newline;
  const prefix = !before || before.endsWith(gap) ? "" : before.endsWith(newline) ? newline : gap;
  const suffix = after.startsWith(gap) ? "" : !after || after.startsWith(newline) ? newline : gap;
  return { start, end, text: prefix + links.join(gap) + suffix };
}
