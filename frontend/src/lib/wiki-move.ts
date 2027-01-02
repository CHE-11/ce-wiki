import { createProcessor } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import { mediaInfo } from "./media-types";
import { dirName, movedPaths, projectKey, type PathMove } from "./paths";
import { aliasIndex, extractWikiLinks, isVaultNote, markdownTarget, noteTitle, slashPath, wikiResolver, type WikiLink } from "./wiki-links";
import type { VaultNote } from "./wiki-index";
import type { ImportUpdate } from "./workbench-client";

type Note = Pick<VaultNote, "path" | "text" | "aliases" | "links">;
type Range = { start: number; end: number };
type Edit = Range & { value: string };
type Node = {
  type: string;
  url?: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: Node[];
};

const markdown = createProcessor({ format: "md", remarkPlugins: [remarkGfm] });

function encoded(path: string) {
  return path.split("/").map(part => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29")).join("/");
}

function relativePath(from: string, to: string) {
  const folder = from.split("/").slice(0, -1);
  const target = to.split("/");
  let common = 0;
  while (common < folder.length && common < target.length - 1 && folder[common] === target[common]) common++;
  return "../".repeat(folder.length - common) + target.slice(common).join("/");
}

/** Only replace destination bytes. Serializing the syntax tree would reformat unrelated text. */
function markdownEdits(text: string, edits: Edit[], rewrite: (path: string) => string | null) {
  const protectedRanges: Range[] = [];
  function visit(node: Node) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start != null && end != null) {
      if (node.type === "code" || node.type === "inlineCode" || node.type === "html" || node.url != null) {
        protectedRanges.push({ start, end });
      }
      if (node.url) {
        const path = node.url.split(/[?#]/, 1)[0];
        const next = path && rewrite(path);
        if (next && next !== path) {
          const base = node.children?.at(-1)?.position?.end.offset ?? start;
          const raw = text.slice(base, end);
          // Match the actual URL after the label, even if the label contains the same path.
          const marker = node.type === "definition" ? /\]:\s*<?/g : /\]\(\s*<?/g;
          for (const match of raw.matchAll(marker)) {
            const offset = match.index + match[0].length;
            if (raw.startsWith(path, offset)) {
              edits.push({ start: base + offset, end: base + offset + path.length, value: next });
              break;
            }
          }
        }
      }
    }
    node.children?.forEach(visit);
  }
  if (/\][(:]|[\x60~]{2}|<!--|^ {4}\S/m.test(text)) visit(markdown.parse(text));
  return protectedRanges;
}

function wikiEdit(link: WikiLink, dest: string): Edit {
  // A '#' in a new folder name would otherwise become a heading fragment.
  if (/[#\[\]|\x60<>*]/.test(dest)) {
    const alt = link.embed && /^\d+(x\d+)?$/.test(link.alias) ? "|" + link.alias : link.alias;
    const label = (alt || link.target).replace(/([\\\[\]*_\x60<>])/g, "\\$1");
    const hash = link.heading ? "#" + encodeURIComponent(link.heading) : "";
    return { ...link, value: (link.embed ? "!" : "") + "[" + label + "](/" + encoded(dest.replace(/^\//, "")) + hash + ")" };
  }
  const start = link.start + link.raw.indexOf(link.target, link.embed ? 3 : 2);
  return { start, end: start + link.target.length, value: dest };
}

/** Resolve all references in the original vault. A batch may swap names or move both ends of a link. */
export async function planVaultMove(
  moves: PathMove[], notes: readonly Note[], files: readonly string[],
  onScan?: (checked: number, total: number) => void,
) {
  onScan?.(0, notes.length);
  let lastReport = performance.now();
  const moved = movedPaths(moves, () => {});
  const destinations = new Set(moves.map(move => projectKey(move.to)));
  const replaced = (path: string) => moved(path) === path && destinations.has(projectKey(path));
  const paths = [...notes.map(note => note.path), ...files];
  // Newly attached files may be visible in Explorer before the watcher indexes them.
  for (const { from } of moves) {
    if (!paths.some(path => path === from || path.startsWith(from + "/"))) paths.push(from);
  }
  const changed = new Set<string>();
  for (const path of paths) {
    const next = moved(path);
    if (next !== path) changed.add(path).add(next);
  }
  const before = wikiResolver(paths, aliasIndex(notes));
  const after = wikiResolver(paths.filter(path => !replaced(path)).map(moved),
    aliasIndex(notes.filter(note => !replaced(note.path)).map(note => ({ path: moved(note.path), aliases: note.aliases }))));

  function rewrite(from: string, text: string, links?: readonly WikiLink[]) {
    if (!text.includes("[")) return text;
    const to = moved(from);
    const edits: Edit[] = [];
    const protectedRanges = markdownEdits(text, edits, path => {
      const target = markdownTarget(from, path);
      if (!target) return null;
      const original = before("", target, true);
      if (!original) return null;
      let dest = moved(original);
      if (dest === original && (path.startsWith("/") || dirName(from) === dirName(to))) return null;
      if (!isVaultNote(path) && isVaultNote(original) && isVaultNote(dest)) {
        const short = dest.replace(/\.(md|markdown|mdx)$/i, "");
        if (after("", short, true) === dest) dest = short;
      }
      if (markdownTarget(to, path) === dest) return null;
      const relative = path.startsWith("/") ? "/" + dest : relativePath(to, dest);
      const prefix = path.startsWith("./") && !relative.startsWith("../") ? "./" : "";
      return prefix + encoded(relative);
    });

    for (const link of links ?? extractWikiLinks(text)) {
      if (!link.target || text[link.start - 1] === "\\" || protectedRanges.some(range => range.start <= link.start && link.start < range.end)) continue;
      const target = slashPath(link.target);
      if (/[:\x00-\x1f]|^\/\//.test(target)) continue;
      const qualified = target.includes("/");
      const media = link.embed && mediaInfo(target);
      // Media embeds prefer an exact vault-root path, including a bare root filename.
      const resolve = (lookup: typeof before, source: string) =>
        (media && lookup("", target, true)) || lookup(source, target, qualified);
      const original = resolve(before, from);
      if (!original) continue;
      const dest = moved(original);
      const alias = noteTitle(target).toLowerCase() !== noteTitle(original).toLowerCase();
      if ((original === dest || alias) && resolve(after, to) === dest) continue;
      let name = isVaultNote(original) && !isVaultNote(target) ? dest.replace(/\.(md|markdown|mdx)$/i, "") : dest;
      if (after("", name, true) !== dest) name = dest;
      if (target.startsWith("/") || (!media && after(to, name, true) !== dest)) name = "/" + name;
      if (name !== link.target) edits.push(wikiEdit(link, name));
    }

    let result = "";
    let cursor = 0;
    for (const edit of edits.sort((a, b) => a.start - b.start)) {
      result += text.slice(cursor, edit.start) + edit.value;
      cursor = edit.end;
    }
    return result + text.slice(cursor);
  }

  const updates: ImportUpdate[] = [];
  for (const [index, note] of notes.entries()) {
    // Give the webview a chance to paint during long Markdown scans.
    if (onScan && performance.now() - lastReport >= 32) {
      if (index > 0) onScan(index, notes.length);
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      lastReport = performance.now();
    }
    if (replaced(note.path)) continue;
    const next = rewrite(note.path, note.text, note.links);
    if (next !== note.text) {
      updates.push({ path: note.path, before: note.text, after: next });
      changed.add(note.path);
    }
  }
  if (notes.length) onScan?.(notes.length, notes.length);
  return { updates, rewrite, changed: [...changed] };
}
