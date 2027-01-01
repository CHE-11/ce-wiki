import type { ExtraProps } from "react-markdown";
import type { TextSpan } from "./markdown-selection";

type Element = NonNullable<ExtraProps["node"]>;

export type LiveSpan = TextSpan & { inline?: boolean; link?: "wiki" | "label" };

// Keep offsets in the original Markdown even when the field only contains the
// visible label. Complex inline formatting stays editable as Markdown.
export function liveSpan(source: string, start: number, end: number, tag: string, link: boolean): LiveSpan {
  const line = source.slice(start, end);
  if (tag === "LI") start += /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/.exec(line)?.[0].length ?? 0;
  else if (/^H[1-6]$/.test(tag)) start += /^ {0,3}#{1,6}[ \t]+/.exec(line)?.[0].length ?? 0;
  if (link) {
    const body = source.slice(start, end);
    if (/^\[\[[^\[\]|#]+\]\]$/.test(body)) return { start: start + 2, end: end - 2, inline: true, link: "wiki" };
    const alias = /^\[\[[^\[\]|]+\|([^\[\]|]+)\]\]$/.exec(body);
    if (alias) return { start: end - 2 - alias[1].length, end: end - 2, inline: true, link: "label" };
    const markdown = /^\[([^\[\]]+)\]\(.*\)$/.exec(body);
    if (markdown) return { start: start + 1, end: start + 1 + markdown[1].length, inline: true, link: "label" };
  }
  return { start, end, inline: true };
}

function isList(node: Element["children"][number]): node is Element & { tagName: "ul" | "ol" } {
  return node.type === "element" && (node.tagName === "ul" || node.tagName === "ol");
}

// Keep the Markdown elements responsible for spacing, markers and folds mounted.
// Only replace the inline content of the active row. Run after sanitizing and
// before markdownSections so the heading text is still available to the outline.
export function rehypeLiveBlocks({ line }: { line?: number }) {
  return (tree: Pick<Element, "children">) => {
    function mark(block: Element, content: Element, count = content.children.length) {
      const start = block.position!.start.line;
      block.properties["data-md-inline"] = true;
      const label = content.children.slice(0, count).filter(child => child.type !== "text" || child.value.trim());
      if (label.length === 1 && label[0].type === "element" && label[0].tagName === "a") {
        block.properties["data-md-link"] = true;
        if (start === line) label[0].properties["data-md-editor"] = true;
        return;
      }
      if (start !== line) return;
      const children = content.children.splice(0, count);
      const editor: Element = { type: "element", tagName: "span", properties: { "data-md-editor": true }, children };
      // Task toggles are indexed by their rendered checkboxes. Keep the input
      // in place while editing the label so subsequent tasks still match.
      const first = children[0];
      if (first?.type === "element" && first.tagName === "input" && first.properties.type === "checkbox") {
        children.shift();
        content.children.unshift({
          type: "element", tagName: "span", children: [first, editor],
          properties: { className: ["inline-flex", "w-full", "items-center", "gap-[0.25em]", "align-top"] },
        });
      } else content.children.unshift(editor);
    }

    function listRows(list: Element) {
      for (const item of list.children) {
        if (item.type !== "element" || item.tagName !== "li" || !item.position) continue;
        const start = item.position.start.line;
        const nested = item.children.find(isList);
        const count = nested ? item.children.indexOf(nested) : item.children.length;
        const separate = nested?.position && nested.position.start.line > start &&
          item.children.slice(count).every(child => isList(child) || (child.type === "text" && !child.value.trim()));
        const end = separate ? nested.position!.start.line - 1 : item.position.end.line;
        item.properties["data-md-start"] = start;
        item.properties["data-md-end"] = end;
        if (end === start && (!nested || separate)) {
          // Loose lists wrap the label in a paragraph. A tight list has the
          // label and its sublist as siblings inside the same li.
          const paragraph = item.children.find(child => child.type === "element" && child.tagName === "p");
          if (paragraph?.type === "element") mark(item, paragraph);
          else mark(item, item, count);
        }
        if (separate) for (const child of item.children) if (isList(child)) listRows(child);
      }
    }

    for (const block of tree.children) {
      if (block.type !== "element" || !block.position) continue;
      if (isList(block)) listRows(block);
      else if (/^(p|h[1-6])$/.test(block.tagName) && block.position.start.line === block.position.end.line) {
        mark(block, block);
      }
    }
  };
}
