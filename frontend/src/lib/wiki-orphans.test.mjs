import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith("./") && context.parentURL?.includes("/src/lib/") && !name.endsWith(".ts") ? name + ".ts" : name, context);
  },
});
const { buildNote, linkNotes, orphanNotes, otherVaultFiles } = await import("./wiki-index.ts");
const { orphanFiles } = await import("./wiki-orphans.ts");
hooks.deregister();

function note(text) {
  return buildNote("Work/Plan.md", "/vault/Work/Plan.md", text, 1);
}

test("orphan files omit referenced attachments without changing the note graph", () => {
  const files = otherVaultFiles(["Work/Plan.md", "Work/a.pdf", "Other/a.pdf", "Images/Map.png",
    "Archive.zip", "Images/spare.png", "Bin/old.txt", ".ce-ade-vault/state.json"], "Bin");
  const notes = linkNotes([note("[[a.pdf#page=2|report]] ![[Images/Map.png|240]] [[Archive.zip]]")]);
  assert.deepEqual(orphanFiles(notes, files), ["Other/a.pdf", "Images/spare.png"]);
  assert.deepEqual(orphanNotes(notes), notes);
  assert.deepEqual(orphanFiles([note("")], files), files);
});

test("Markdown links and images resolve relative, root, encoded and reference destinations", () => {
  const files = ["Work/plot (1).png", "a #1.pdf", "assets/photo.jpg", "report.csv", "unused.txt"];
  const text = '![plot](plot%20(1).png "plot") [read](/a%20%231.pdf#page=2) ![photo](../assets/photo.jpg?v=1) [data][ref]\n\n[ref]: /report.csv\n[unused]: /unused.txt';
  assert.deepEqual(orphanFiles([note(text)], files), ["unused.txt"]);
});

test("plain names, remote URLs, escaped links, code and invalid paths are not references", () => {
  const files = ["logo.png", "missing.pdf"];
  const text = "logo.png ![](https://example.com/logo.png) [bad](../../logo.png) [bad](%ZZ)\n" +
    "\\[[missing.pdf]] `![[logo.png]]`\n```\n[report](/missing.pdf)\n```";
  assert.deepEqual(orphanFiles([note(text)], files), files);
  assert.deepEqual(orphanFiles([], files), files);
  assert.deepEqual(orphanFiles([note("[[logo.png]]")], ["logo.png"]), []);
});
