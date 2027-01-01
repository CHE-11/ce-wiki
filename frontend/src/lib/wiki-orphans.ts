import { createProcessor } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import { mediaInfo } from "./media-types";
import type { VaultNote } from "./wiki-index";
import { aliasIndex, markdownTarget, slashPath, wikiResolver } from "./wiki-links";

type MarkdownNode = { type: string; url?: string; identifier?: string; children?: MarkdownNode[] };
const markdown = createProcessor({ format: "md", remarkPlugins: [remarkGfm] });
type Destination = { url: string; image: boolean };
// The index retains the links array when only another note's draft changes.
const cached = new WeakMap<VaultNote["links"], Destination[]>();

function markdownDestinations(note: VaultNote) {
  const previous = cached.get(note.links);
  if (previous) return previous;
  const destinations: Destination[] = [];
  const definitions = new Map<string, string>();
  const references: { id: string; image: boolean }[] = [];
  function visit(node: MarkdownNode) {
    if (node.type === "definition" && node.identifier && node.url) {
      if (!definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    } else if (node.url) {
      destinations.push({ url: node.url, image: node.type === "image" });
    } else if (node.identifier && (node.type === "linkReference" || node.type === "imageReference")) {
      references.push({ id: node.identifier, image: node.type === "imageReference" });
    }
    node.children?.forEach(visit);
  }
  visit(markdown.parse(note.text));
  for (const { id, image } of references) {
    const url = definitions.get(id);
    if (url) destinations.push({ url, image });
  }
  cached.set(note.links, destinations);
  return destinations;
}

export function orphanFiles(notes: readonly VaultNote[], files: readonly string[]) {
  if (!files.length) return [];
  const resolve = wikiResolver([...notes.map(note => note.path), ...files], aliasIndex(notes));
  const unused = new Set(files);
  for (const note of notes) {
    for (const link of note.links) {
      const target = slashPath(link.target);
      if (note.text[link.start - 1] === "\\" || /:|^\/\//.test(target)) continue;
      // Like the image renderer, prefer a root file for ![[image.png]].
      const root = link.embed && mediaInfo(target) ? resolve("", target, true) : null;
      const path = root ?? resolve(note.path, target, target.includes("/"));
      if (path) unused.delete(path);
    }
    if (!/\][(:]/.test(note.text)) continue;
    for (const { url, image } of markdownDestinations(note)) {
      const target = markdownTarget(note.path, url.split(/[?#]/, 1)[0]);
      if (!target) continue;
      const path = resolve("", target, true) ?? (!image && resolve(note.path, target));
      if (path) unused.delete(path);
    }
  }
  return [...unused];
}
