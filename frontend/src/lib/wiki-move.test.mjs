import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith(".") && context.parentURL?.includes("/frontend/src/") && !name.endsWith(".ts") ? name + ".ts" : name, context);
  },
});
const { planVaultMove } = await import("./wiki-move.ts");
const { buildNote, linkNotes } = await import("./wiki-index.ts");
const { resolveNoteLink, resolveWikiLink } = await import("./wiki-links.ts");
const { batchRename } = await import("../components/Panels/ExplorerPanel/BatchRename.ts");
hooks.deregister();

const note = (path, text = "") => buildNote(path, "/vault/" + path, text, 1);

test("reference scan progress counts every note, including unchanged and replaced notes", async t => {
  const notes = [note("A.md"), note("Old/A.md"), note("Home.md", "[[A]]")];
  // Simulate slow notes so intermediate updates are independent of machine speed.
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed += 100);
  const progress = [];
  const { updates } = await planVaultMove([{ from: "A.md", to: "Old/A.md" }], notes, [],
    (checked, total) => progress.push([checked, total]));
  assert.deepEqual(progress, [[0, 3], [1, 3], [2, 3], [3, 3]]);
  assert.deepEqual(updates.map(edit => edit.after), ["[[Old/A]]"]);
});

test("a move edits the saved text and latest draft independently, preserving anchors and aliases", async () => {
  const source = note("Home.md", "See [[Alpha]] and ![[Alpha#Head]]");
  const alpha = note("Alpha.md", "---\naliases: [First]\n---");
  const { updates, rewrite } = await planVaultMove([{ from: alpha.path, to: "Projects/Alpha.md" }], [source, alpha], []);
  assert.deepEqual(updates, [{
    path: "Home.md", before: source.text, after: "See [[Projects/Alpha]] and ![[Projects/Alpha#Head]]",
  }]);
  const draft = "[[First]] ![[ Alpha.md#^abc|Read me]] [[Alpha|Alias]] unsaved";
  assert.equal(rewrite(source.path, draft), "[[First]] ![[ Projects/Alpha.md#^abc|Read me]] [[Projects/Alpha|Alias]] unsaved");
  const [home, moved] = linkNotes([note(source.path, updates[0].after), note("Projects/Alpha.md", alpha.text)]);
  assert.deepEqual(home.resolved, [moved.path]);
  assert.deepEqual(moved.inlinks, [home.path]);
});

test("a duplicate name, similarly prefixed folder, and missing qualified path stay distinct", async () => {
  const text = "[[A/Plan]] [[B/Plan]] ![[A/Plan.md#Intro|p]] [Plan](A/Plan.md) " + "\x60[[A/Plan]]\x60";
  const local = note("B/Here.md", "[[Plan]] [[Missing/Plan]] [[AA/Plan]] [missing](../Missing/Plan.md)");
  const { updates } = await planVaultMove([{ from: "A/Plan.md", to: "Archive/Plan.md" }], [
    note("Home.md", text), local, note("A/Plan.md"), note("B/Plan.md"), note("AA/Plan.md"),
  ], []);
  assert.deepEqual(updates, [{
    path: "Home.md", before: text,
    after: "[[Archive/Plan]] [[B/Plan]] ![[Archive/Plan.md#Intro|p]] [Plan](Archive/Plan.md) " + "\x60[[A/Plan]]\x60",
  }]);
});

test("folder moves update nested notes and media, rebasing outgoing URLs from the original location", async () => {
  const home = note("Home.md", "![[Docs/pic.png|Caption|320]] [[Docs/sub/Guide]] [ref][g]\r\n\r\n[g]: <Docs/sub/Guide.markdown#part> 'title'\r\n");
  const guide = note("Docs/sub/Guide.markdown", "![Pic](../pic.png) [Home](../../Home.md?a=2#top) ![Logo](/logo.png)");
  const { updates } = await planVaultMove([{ from: "Docs", to: "New folder/Docs" }], [home, guide], ["Docs/pic.png", "logo.png"]);
  assert.deepEqual(updates, [
    { path: home.path, before: home.text, after: "![[New folder/Docs/pic.png|Caption|320]] [[New folder/Docs/sub/Guide]] [ref][g]\r\n\r\n[g]: <New%20folder/Docs/sub/Guide.markdown#part> 'title'\r\n" },
    { path: guide.path, before: guide.text, after: "![Pic](../pic.png) [Home](../../../Home.md?a=2#top) ![Logo](/logo.png)" },
  ]);
});

test("media and file moves preserve image dimensions, encoded URLs, titles and fragments", async () => {
  const body = "![alt|100](../old/a%20b.png \"title\") ![[a b.png|300]] [[old/file.pdf#page=4|PDF]] [file](/old/file.pdf?x#h)";
  const { updates } = await planVaultMove([
    { from: "old/a b.png", to: "new/a (1).png" }, { from: "old/file.pdf", to: "new/file.pdf" },
  ], [note("notes/Post.mdx", body)], ["old/a b.png", "old/file.pdf"]);
  assert.equal(updates[0].after, "![alt|100](../new/a%20%281%29.png \"title\") ![[new/a (1).png|300]] [[new/file.pdf#page=4|PDF]] [file](/new/file.pdf?x#h)");
});

test("escaping, code, examples, external URLs and invalid paths are left alone", async () => {
  const examples = [
    "~~~md", "[[A]] [A](A.md)", "~~~", "", "    [[A]]", "",
    "\x60[[A]]\x60 \x60[A](A.md)\x60 \\[[A]] <!-- [[A]] -->",
    "[#](#A) [url](https://example.org/A.md) [host](//host/A.md) [bad](%XX) [up](../A.md)",
  ].join("\n");
  const { updates } = await planVaultMove([{ from: "A.md", to: "B.md" }], [note("A.md"), note("Example.md", examples)], []);
  assert.deepEqual(updates, []);
});

test("moving the source or introducing a duplicate must not redirect an existing link", async () => {
  const home = note("X/Home.md", "[[Plan]] [plan](Plan.md) [[Local]]");
  const { updates } = await planVaultMove([{ from: home.path, to: "Y/Home.md" }], [
    home, note("X/Plan.md"), note("Y/Plan.md"), note("Local.md"), note("Y/Local.md"),
  ], []);
  assert.equal(updates[0].after, "[[X/Plan]] [plan](../X/Plan.md) [[/Local]]");
  assert.equal(resolveWikiLink("Y/Home.md", "/Local", ["Local.md", "Y/Local.md"]), "Local.md");
  assert.equal(resolveNoteLink("Y/Home.md", "../X/Plan.md", ["X/Plan.md", "Y/X/Plan.md"]).path, "X/Plan.md");
});

test("replacing a file never writes edits from the discarded destination", async () => {
  const { updates } = await planVaultMove([{ from: "A.md", to: "Old/A.md" }], [
    note("Old/A.md", "discard [[A]]"), note("A.md", "keep [[A]]"), note("Home.md", "[[Old/A]] [[A]]"),
  ], []);
  assert.deepEqual(updates.map(edit => edit.after), ["keep [[Old/A]]", "[[Old/A]] [[Old/A]]"]);
});

test("a second move can refresh both ends of the first move before the file watcher catches up", async () => {
  const notes = [note("A.md", "[[B]]"), note("B.md", "[[A]]"), note("Other.md")];
  const first = await planVaultMove([{ from: "A.md", to: "Docs/A.md" }], notes, []);
  assert.deepEqual(new Set(first.changed), new Set(["A.md", "Docs/A.md", "B.md"]));
  const second = await planVaultMove([{ from: "B.md", to: "Docs/B.md" }], [
    note("Docs/A.md", notes[0].text), note("B.md", first.updates[0].after), notes[2],
  ], []);
  assert.deepEqual(second.updates, [{ path: "Docs/A.md", before: "[[B]]", after: "[[Docs/B]]" }]);
});

test("parent paths, linked images and not-yet-indexed attachments follow the exact file", async () => {
  const post = note("Sub/Post.md", "[[../Guide#A]] [![logo](../pic.png)](../pic.png) ![[pic.png|240]]");
  const { updates } = await planVaultMove([
    { from: "Guide.md", to: "Here/Guide.md" }, { from: "pic.png", to: "Here/pic.png" },
  ], [post, note("Guide.md"), note("Sub/Guide.md")], []);
  assert.equal(updates[0].after, "[[Here/Guide#A]] [![logo](../Here/pic.png)](../Here/pic.png) ![[Here/pic.png|240]]");
});

test("batch swaps send checked edits only at the final rename, using staged paths", async t => {
  const files = new Map([["A.md", "[[B]]"], ["B.md", "[[A]]"], ["Home.md", "[[A]] [[B]]"]]);
  const original = [...files].map(([path, text]) => note(path, text));
  const calls = [];
  const prior = globalThis.window;
  t.after(() => { globalThis.window = prior; });
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (name, args) => {
    if (name === "stat_path") return { exists: files.has(args.path), folder: false };
    assert.equal(name, "rename_project_path");
    calls.push(args);
    for (const { path, before, after } of args.updates ?? []) {
      assert.equal(files.get(path), before);
      files.set(path, after);
    }
    files.set(args.to, files.get(args.from));
    files.delete(args.from);
  } } };
  const selection = ["A.md", "B.md"].map(relativePath => ({ rootProject: "/vault", relativePath, isFolder: false }));
  await batchRename(selection, "B.md\nA.md", async (moves, apply) => apply((await planVaultMove(moves, original, [])).updates));
  assert.deepEqual(calls.map(call => call.updates?.length ?? 0), [0, 0, 0, 3]);
  assert.deepEqual(Object.fromEntries(files), { "Home.md": "[[B]] [[A]]", "B.md": "[[A]]", "A.md": "[[B]]" });
});
