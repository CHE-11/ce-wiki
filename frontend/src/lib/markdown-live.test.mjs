import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { liveSpan, rehypeLiveBlocks } from "./markdown-live.ts";
import { markdownSections } from "./markdown-sections.ts";

function preview(source, line) {
  const slot = tag => ({ node, children, ...props }) => node.properties["data-md-editor"]
    ? createElement("textarea", { rows: 1 })
    : createElement(tag, props, children);
  return renderToStaticMarkup(createElement(Markdown, {
    remarkPlugins: [remarkGfm],
    rehypePlugins: [rehypeRaw, rehypeSanitize, [rehypeLiveBlocks, { line }], markdownSections],
    components: { span: slot("span"), a: slot("a") },
  }, source));
}

test("editing one row preserves adjacent links, nested lists and the following section", () => {
  const source = "- [First](one)\n- [Second](two)\n  - [Child](three)\n- [Last](four)\n\n---\n\n## Next";
  for (const [line, href] of [[2, "two"], [3, "three"]]) {
    const html = preview(source, line);
    assert.equal(html.match(/<li /g).length, 4);
    assert.equal(html.match(/<ul[ >]/g).length, 2);
    assert.equal(html.match(/<textarea/g).length, 1);
    assert.equal(html.match(/<a /g).length, 3);
    assert.ok(!html.includes('href="' + href + '"'));
    assert.match(html, /<hr .*<section .*<h2 .*Next/s);
  }
});

test("headings keep their section, task checkboxes keep their order and code uses block editing", () => {
  const source = "## Heading\n\n- [ ] First\n- [x] Second\n\n~~~\ntext\n~~~";
  assert.match(preview(source, 1), /data-md-title="Heading"[^>]*><h2 [^>]*><textarea/);
  assert.match(preview(source, 3), /<input [^>]*checkbox.*<textarea.*<input [^>]*checked/s);
  assert.doesNotMatch(preview(source, 6), /<textarea/);
});

test("inline changes preserve the exact list markers, heading prefixes and link destinations", () => {
  for (const [tag, row, value, updated] of [
    ["LI", "- [[Personality]]", "Personality", "- [[Edit]]"],
    ["LI", "  12. [[Page#Part|Alias]]", "Alias", "  12. [[Page#Part|Edit]]"],
    ["LI", "\t* [Read more](https://example.org/link)", "Read more", "\t* [Edit](https://example.org/link)"],
    ["LI", "- [x] Done", "Done", "- [x] Edit"],
    ["H2", "## Cognitive Science", "Cognitive Science", "## Edit"],
  ]) {
    const note = "Before\n" + row + "\nAfter";
    const span = liveSpan(note, 7, 7 + row.length, tag, true);
    assert.equal(note.slice(span.start, span.end), value);
    assert.equal(note.slice(0, span.start) + "Edit" + note.slice(span.end), "Before\n" + updated + "\nAfter");
  }
  const row = "- [[One]] and [[Two]]";
  const full = liveSpan(row, 0, row.length, "LI", false);
  assert.equal(row.slice(full.start, full.end), "[[One]] and [[Two]]");
});
