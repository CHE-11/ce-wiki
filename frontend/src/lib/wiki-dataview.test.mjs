import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith("./") && !name.endsWith(".ts") ? name + ".ts" : name, context);
  },
});
const { DATAVIEW_COLUMNS, dataviewProperties, filterDataviewResult, runDataviewQuery } = await import("./wiki-dataview.ts");
const { buildNote, linkNotes } = await import("./wiki-index.ts");
hooks.deregister();

function notes() {
  return linkNotes([
    buildNote("Projects/Alpha.md", "/vault/Projects/Alpha.md", "---\nstatus: open\ntags: [work]\n---\n# Alpha\nSee [[Beta]]\n- [ ] Write draft\n", 2),
    buildNote("Projects/Beta.md", "/vault/Projects/Beta.md", "---\nstatus: done\ntags: [work]\n---\n# Beta\n- [x] Ship\n", 1),
    buildNote("Inbox.md", "/vault/Inbox.md", "# Inbox\n#home\n", 3),
  ]);
}

test("panel search narrows existing rows and groups without changing the query or its limit", () => {
  const grouped = runDataviewQuery("TABLE status\nGROUP BY file.folder", notes());
  const filtered = filterDataviewResult(grouped, " DONE ");
  assert.deepEqual(filtered.groups.map(group => group.key), ["Projects"]);
  assert.deepEqual(filtered.rows.map(row => row.note.title), ["Beta"]);
  assert.deepEqual(filtered.groups[0].rows, filtered.rows);
  assert.equal(filterDataviewResult(grouped, "(none)").rows[0].note.title, "Inbox");
  assert.equal(filterDataviewResult(grouped, "no match").groups.length, 0);
  assert.equal(filterDataviewResult(grouped, "  ").rows.length, 3);
  const list = runDataviewQuery("LIST\nSORT file.name DESC\nLIMIT 2", notes());
  assert.deepEqual(filterDataviewResult(list, ".md").rows.map(row => row.note.title), ["Inbox", "Beta"]);
  assert.equal(filterDataviewResult(list, "projects/").rows.length, 1);
  assert.equal(filterDataviewResult(list, "alpha").rows.length, 0);
});

test("the columns in query help resolve against each result and the open note", () => {
  const catalog = notes();
  const query = "TABLE " + DATAVIEW_COLUMNS.map(column => column.name).join(", ");
  const result = runDataviewQuery(query, catalog, catalog[2]);
  assert.deepEqual(result.rows[0].values, {
    "file.name": "Alpha", "file.title": "Alpha", "file.link": "[[Alpha]]",
    "file.path": "Projects/Alpha.md", "file.folder": "Projects", "file.mtime": "2",
    "file.tags": "work", "file.aliases": "", "file.outlinks": "Beta", "file.inlinks": "",
    "this.file.name": "Inbox", "this.file.path": "Inbox.md",
  });
  assert.equal(result.rows[1].values["file.inlinks"], "Projects/Alpha.md");
  assert.equal(runDataviewQuery(query, catalog).rows[0].values["this.file.name"], "");
});

test("query help discovers distinct vault properties, nested keys and list lengths", () => {
  assert.deepEqual(dataviewProperties([]), []);
  const extra = buildNote("Info.md", "/vault/Info.md", "---\nmeta:\n  owner: Pat\nfile:\n  name: Custom\n---\n", 4);
  const fields = dataviewProperties([...notes(), extra]);
  assert.deepEqual(fields, ["file.frontmatter.file.name", "meta.owner", "status", "tags", "tags.length"]);
  const result = runDataviewQuery("TABLE " + fields.join(", "), [notes()[0], extra]);
  assert.equal(result.rows[0].values["tags.length"], "1");
  assert.equal(result.rows[1].values["meta.owner"], "Pat");
  assert.equal(result.rows[1].values["file.frontmatter.file.name"], "Custom");
});

test("TABLE queries filter folder, tag and frontmatter", () => {
  const result = runDataviewQuery("TABLE status, file.mtime\nFROM \"Projects\"\nWHERE status = \"open\"\nSORT file.name ASC", notes());
  assert.equal(result.error, undefined);
  assert.deepEqual(result.rows.map(row => row.note.title), ["Alpha"]);
  assert.equal(result.rows[0].values.status, "open");
});

test("LIST FROM only returns notes under the requested folder, sorted by name", () => {
  const query = 'LIST FROM "Longterm Planning"\nSORT file.name ASC';
  const missing = runDataviewQuery(query, notes());
  assert.equal(missing.error, undefined);
  assert.deepEqual(missing.rows.map(row => row.note.path), []);

  const catalog = ["Longterm Planning/Zulu.md", "Longterm Planning/Next/Alpha.md", "Longterm Planning Archive/Old.md"]
    .map(path => buildNote(path, "/vault/" + path, "", 1));
  const result = runDataviewQuery(query, catalog);
  assert.deepEqual(result.rows.map(row => row.note.path), ["Longterm Planning/Next/Alpha.md", "Longterm Planning/Zulu.md"]);
});

test("inline FROM preserves TABLE columns and uses the same sources as a separate FROM line", () => {
  const catalog = notes();
  for (const source of ['"Projects"', "#work", "[[Beta]]"]) {
    const inline = runDataviewQuery("TABLE file.name, status from " + source, catalog);
    const multiline = runDataviewQuery("TABLE file.name, status\nFROM " + source, catalog);
    assert.deepEqual(inline, multiline);
  }
});

test("LIST and unsupported queries report useful results", () => {
  const listed = runDataviewQuery("LIST\nFROM #work\nLIMIT 1", notes());
  assert.equal(listed.rows.length, 1);
  for (const query of ["SELECT *", "TASK"]) assert.match(runDataviewQuery(query, notes()).error ?? "", /LIST or TABLE/);
});

test("OR, FLATTEN, GROUP BY and nested fields work", () => {
  const catalog = linkNotes([
    buildNote("Projects/Alpha.md", "/vault/Projects/Alpha.md", "---\nstatus: open\ntags: [work, home]\nmeta:\n  owner: Pat\n---\n# Alpha\n", 2),
    buildNote("Projects/Beta.md", "/vault/Projects/Beta.md", "---\nstatus: done\ntags: [work]\n---\n# Beta\n", 1),
    buildNote("Inbox.md", "/vault/Inbox.md", "# Inbox\n", 3),
  ]);
  const either = runDataviewQuery("LIST\nWHERE status = \"open\" OR status = \"done\"", catalog);
  assert.deepEqual(either.rows.map(row => row.note.title).sort(), ["Alpha", "Beta"]);
  const flat = runDataviewQuery("TABLE file.tags\nFROM \"Projects\"\nFLATTEN tags", catalog);
  assert.equal(flat.rows.length, 3);
  const grouped = runDataviewQuery("LIST\nFROM \"Projects\"\nGROUP BY status", catalog);
  assert.deepEqual(grouped.groups?.map(group => group.key), ["done", "open"]);
  const nested = runDataviewQuery("TABLE meta.owner\nWHERE meta.owner = \"Pat\"", catalog);
  assert.equal(nested.rows[0]?.values["meta.owner"], "Pat");
});
