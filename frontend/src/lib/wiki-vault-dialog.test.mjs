import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire, registerHooks } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { createContext, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith("./") && !name.endsWith(".ts") ? name + ".ts" : name, context);
  },
});
const libraries = {};
for (const name of ["wiki-vault", "wiki-layout", "wiki-shortcuts", "commands", "recent-vaults", "wiki-nav", "paths", "tree", "cn", "wiki-dataview", "wiki-index", "wiki-links"]) {
  libraries["@/lib/" + name] = await import("./" + name + ".ts");
}
hooks.deregister();

async function component(name, mocks = {}, exportName = name) {
  const source = await readFile(new URL("../components/Wiki/" + name + ".tsx", import.meta.url), "utf8");
  const extra = exportName === null ? "" : "\nexport { " + exportName + " as TestedComponent };";
  const { outputText } = ts.transpileModule(source + extra, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require: id => mocks[id] ?? libraries[id] ?? (id.startsWith(".") || id.startsWith("@") ? {} : require(id)),
  });
  return exportName === null ? exports : exports.TestedComponent;
}

test("Wiki chat uses compact Gateway model, thinking and access menus and locks them while running", async () => {
  const Controls = await component("ChatControls", {
    "@/lib/agent-models": await import("./agent-models.ts"),
    "../ThinkingLevelIcon": { ThinkingLevelIcon: () => null, thinkingLevelColor: () => "" },
    "../Settings/ModelCombobox": { ModelCombobox: () => null },
  });
  const props = {
    catalog: [], access: "read-project-strict",
    offered: ["low", "high"], saved: "low", override: null, running: false,
  };
  const render = changes => renderToStaticMarkup(createElement(Controls, { ...props, ...changes }));
  const html = render({});
  assert.doesNotMatch(html, /<select/);
  assert.equal(html.match(/aria-haspopup="menu"/g)?.length, 2);
  assert.doesNotMatch(html, /wiki-chat-provider/);
  assert.match(html, /aria-label="Thinking level, Low"/);
  assert.match(html, /aria-label="Mode, Read"/);
  assert.match(render({ override: "high" }), /aria-label="Thinking level, High"/);
  assert.equal(render({ running: true }).match(/disabled=""/g)?.length, 2);
});

test("Wiki turns send the displayed thinking level and respect the selected model's limits", async () => {
  let send, controls, request;
  const chat = { items: [], loaded: true };
  const catalog = [{ id: "demo", efforts: ["low", "high"] }];
  const Panel = await component("ChatPanel", {
    "@/lib/agent-models": await import("./agent-models.ts"),
    "./GatewaySettings": { useGateway: () => ({ catalog }), GatewaySettings: () => null },
    "@/lib/stores/wiki-ai": {
      wikiChatKey: () => "chat", useWikiAi: select => select({ chats: { chat } }),
      sendWikiTurn: (_, turn) => request = turn.prepare(),
      setWikiThinking: (_, model, level) => { chat.thinking = level ? { model, level } : undefined; },
    },
    "@/lib/wiki-index": { tagIndex: () => [] },
    "@/lib/wiki-links": { aliasIndex: () => ({}), wikiResolver: () => () => null },
    "@/lib/wiki-context": { mentionedTags: () => [] },
    "@/lib/wiki-mentions": { mentionedWikiSkills: () => [], mentionedWikiPaths: () => [] },
    "@/lib/wiki-agent": { composeWikiPrompt: () => "test", wikiRulePaths: () => [] },
    "./useNoteSelection": { useNoteSelection: () => null },
    "./ChatComposer": { ChatComposer: props => { send = props.onSend; controls = props.children.props; return null; } },
  });
  function renderChat(session = "chat") {
    return renderToStaticMarkup(createElement(Panel, {
      root: "/vault", notes: [], notePath: null, model: "demo", session,
      onBeforeSend: async () => {}, onModel: () => {},
    }));
  }
  async function turn() {
    renderChat();
    send("hello");
    return request;
  }
  assert.equal((await turn()).thinking, null);
  controls.onThinking("low");
  assert.equal((await turn()).thinking, "low");
  controls.onModel("other");
  assert.equal((await turn()).thinking, null);
  chat.thinking = { model: "demo", level: "max" };
  assert.equal((await turn()).thinking, null);
  catalog[0].efforts = [];
  controls.onThinking("high");
  assert.equal((await turn()).thinking, null);
  chat.permission = { title: "Move A.md to trash", individual: true, before: "First", after: null };
  assert.match(renderChat(), /Allow once/);
  assert.doesNotMatch(renderChat(), /Allow this turn/);
  chat.permission.individual = false;
  assert.match(renderChat(), /Allow this turn/);
  chat.permission = undefined;
  assert.match(renderChat("legacy-0-chat-old"), /Read-only history/);
});

test("Wiki search marks repeated matches and keeps the first visible in long snippets", async () => {
  const highlight = await component("SearchFields", {}, "highlightedText");
  const text = "A long prefix 😀" + "x".repeat(15) + "Te <te>";
  const first = text.indexOf("Te");
  const html = renderToStaticMarkup(highlight("snippet", text, [[first, first + 2], [first + 4, first + 6]], true));
  assert.ok(html.startsWith("…😀" + "x".repeat(15)), html);
  assert.match(html, /<mark [^>]*>Te<\/mark> &lt;<mark [^>]*>te<\/mark>&gt;/);
  assert.equal(renderToStaticMarkup(highlight("title", "Unchanged", [])), "Unchanged");
});

test("rendered note links distinguish web URLs from vault paths and can omit either icon", async () => {
  const { NoteLink, NoteLinkSettings, LinkPreview } = await component("NoteLink", {
    "@/lib/wiki-links": await import("./wiki-links.ts"),
  }, null);
  const settings = libraries["@/lib/wiki-vault"].parseVaultSettings({
    internalLinkStyle: "bold", externalLinkStyle: "underlined", externalLinkIcon: "globe",
  });
  const render = (href, changes, missing = false) => renderToStaticMarkup(
    createElement(NoteLinkSettings.Provider, { value: { ...settings, ...changes } },
      createElement(NoteLink, { href, missing }, "Read more")));
  for (const href of ["wiki-link:target=Guide", "Guide.md", "#heading"]) {
    assert.match(render(href), /font-bold/);
    assert.doesNotMatch(render(href), /<svg/);
    assert.match(render(href, { internalLinkIcon: "note" }), /<svg/);
  }
  const url = "HTTPS://example.com";
  assert.match(render(url), /underline-offset-2/);
  assert.match(render(url), /<svg[^>]*aria-hidden="true"/);
  assert.doesNotMatch(render(url, { externalLinkIcon: "none", internalLinkIcon: "link" }), /<svg/);
  assert.match(render("wiki-link:target=Missing", {}, true), /text-amber/);
  assert.doesNotMatch(render("Guide.md", { internalLinkStyle: "plain" }), /text-sky|font-bold/);
  assert.match(render("Guide.md", { internalLinkStyle: "highlighted" }), /bg-sky/);
  const sample = renderToStaticMarkup(createElement(LinkPreview, { settings }));
  assert.equal(sample.match(/<svg/g)?.length, 1);
});

test("Live Preview and Reading use the note font size at the current app zoom", async () => {
  const zoom = await import("./zoom.ts");
  let percent = 100;
  const NotePreview = await component("NotePreview", {
    "@/lib/zoom": { ...zoom, useZoomLevel: () => percent },
    "@/lib/wiki-links": { slashPath: path => path, aliasIndex: () => new Map() },
    "./settings": await import("../components/Wiki/settings.ts"),
    "./VaultFiles": { VaultFiles: createContext({ paths: [] }) },
    "./LinkDialog": { OpenWikiLink: createContext(null) },
    "../Editor/MarkdownSection": { MarkdownFolds: createContext(null) },
    "./LivePreview": { LivePreview: () => "live block" },
    "./NoteMarkdown": { NoteMarkdown: () => "reading block" },
  });
  for (const live of [true, false]) {
    for (const [fontSize, level, expected] of [[14, 100, 14], [20, 100, 20], [20, 120, 24]]) {
      percent = level;
      const settings = libraries["@/lib/wiki-vault"].parseVaultSettings({ fontSize, editorFontSize: 11 });
      const html = renderToStaticMarkup(createElement(NotePreview, {
        id: "preview", path: "note.md", notes: [], text: "Hello", live, settings, fontSize, onChange() {},
      }));
      assert.ok(html.includes(live ? "live block" : "reading block"));
      assert.ok(html.includes("font-size:" + expected + "px"), html);
    }
  }
});

test("vault settings mark the current folder once and offer other recent folders by path", async () => {
  const runtime = await import("react/jsx-runtime");
  const actions = new Map();
  const SettingsDialog = await component("SettingsDialog", {
    "react/jsx-runtime": { ...runtime, jsxs(type, props, key) {
      if (type === "button") actions.set(props.id, props.onClick);
      return runtime.jsxs(type, props, key);
    } },
    "../Dialogs/Dialog": { Dialog: ({ children }) => children },
    "@/lib/appearance": { THEMES: [], readAppearance: () => ({}) },
    "./settings": await import("../components/Wiki/settings.ts"),
  });
  for (const vaultPath of ["C:\\Notes\\Field Notes", "/home/me/" + "a".repeat(100) + "/Field Notes"]) {
    const recentVaults = ["/other/Field Notes", vaultPath + "/", "/home/me/Work"];
    const selected = [];
    const html = renderToStaticMarkup(createElement(SettingsDialog, {
      open: true, vaultPath, recentVaults, onOpenVault: path => selected.push(path),
    }));
    assert.match(html, /id="wiki-settings-vault-name"[^>]*>Field Notes</);
    assert.ok(html.includes(">" + vaultPath + "</p>"));
    assert.match(html, />Add vault<.*>Recent vaults</);
    assert.match(html, /id="wiki-settings-current-vault"[^>]*aria-current="true"/);
    assert.match(html, />Current</);
    assert.equal(html.split(vaultPath).length, 2);
    assert.match(html, />\/other\/Field Notes<.*>\/home\/me\/Work</);
    assert.match(html, /id="wiki-settings-tab-app"/);
    assert.match(html, /id="wiki-settings-tab-modules"/);
    assert.match(html, /id="wiki-settings-tab-shortcuts"/);
    actions.get("wiki-open-vault")({ type: "click" });
    actions.get("wiki-settings-recent-vault-0")();
    actions.get("wiki-settings-recent-vault-1")();
    assert.deepEqual(selected, [undefined, "/other/Field Notes", "/home/me/Work"]);
  }
});

test("App updates install the checked version once, show progress and allow retry", async () => {
  let resolve, calls = 0, check, install, failInstall;
  let dirty = true;
  const installs = [];
  const { createStore } = await import("zustand/vanilla");
  const runtime = await import("react/jsx-runtime");
  const AppUpdates = await component("AppUpdates", {
    "react/jsx-runtime": { ...runtime, jsxs(type, props, key) {
      if (props.id === "wiki-settings-check-updates") check = props.onClick;
      if (props.id === "wiki-settings-install-update") install = props.onClick;
      return runtime.jsxs(type, props, key);
    } },
    zustand: { create: init => {
      const store = createStore(init);
      return Object.assign(() => store.getState(), store);
    } },
    "@/lib/git-client": {
      checkAppUpdate: () => {
        calls++;
        if (calls === 1) return new Promise(done => { resolve = done; });
        if (calls === 2) throw new Error("Offline");
        if (calls === 4) return "1.2.4";
        return null;
      },
      installAppUpdate: (version, progress) => {
        installs.push(version);
        if (installs.length === 2) return progress(100);
        progress(42);
        return new Promise((_, reject) => { failInstall = reject; });
      },
    },
  });
  const render = () => renderToStaticMarkup(createElement(AppUpdates, {
    label: "Check for updates",
    prepareUpdate: async () => { if (dirty) throw new Error("Save your notes first."); },
  }));
  assert.match(render(), /Check for updates/);
  const pending = check();
  await check();
  assert.equal(calls, 1);
  assert.match(render(), /disabled="" aria-busy="true"/);
  resolve("v1.2.3");
  await pending;
  assert.match(render(), /Update available \(v1\.2\.3\)/);
  assert.match(render(), /View release/);
  assert.match(render(), /Update and restart/);
  await install();
  assert.match(render(), /Save your notes first/);
  assert.deepEqual(installs, []);
  dirty = false;
  const updating = install();
  await install();
  await check();
  assert.equal(calls, 1);
  assert.deepEqual(installs, ["v1.2.3"]);
  assert.match(render(), /42%/);
  failInstall(new Error("Download failed"));
  await updating;
  assert.match(render(), /Download failed/);
  assert.doesNotMatch(render(), /42%|disabled=""/);
  await check();
  assert.match(render(), /Check failed\. Offline/);
  assert.doesNotMatch(render(), /View release|Update and restart|Download failed/);
  await check();
  assert.match(render(), /Up to date/);
  assert.doesNotMatch(render(), /Offline|disabled=""/);
  await check();
  assert.match(render(), /Update available \(v1\.2\.4\)/);
  await install();
  assert.deepEqual(installs, ["v1.2.3", "1.2.4"]);
  assert.match(render(), /Installing update…/);
  assert.doesNotMatch(render(), /Download failed/);
});

test("Dataview panels require a name, prefill edits and filter the icon dropdown by name", async () => {
  const Dialog = await component("DataviewPanelDialog", {
    "../Dialogs/Dialog": await component("../Dialogs/Dialog", { "../../lib/cn": libraries["@/lib/cn"] }, null),
    "./DataviewIcons": await component("DataviewIcons", {}, null),
  });
  const html = renderToStaticMarkup(createElement(Dialog, { initialQuery: "LIST" }));
  assert.match(html, /Panel Name/);
  assert.match(html, /role="combobox"[^>]*aria-expanded="false"/);
  assert.match(html, /<button[^>]+disabled=""[^>]*>Create Panel/);
  assert.doesNotMatch(html, /<textarea/);
  const renderEdit = query => renderToStaticMarkup(createElement(Dialog, {
    panel: { id: "dataview-reading", name: "Reading", icon: "Book", query },
  }));
  const edit = renderEdit("LIST\nFROM #books");
  assert.match(edit, /Edit Dataview Panel/);
  assert.match(edit, /value="Reading"/);
  assert.match(edit, /value="Book"/);
  assert.match(edit, /<textarea[^>]*>LIST\nFROM #books<\/textarea>/);
  assert.match(edit, />Save changes<\//);
  assert.doesNotMatch(edit, /disabled=""|role="alert"/);
  for (const query of [" ", "TABLE", "LIST\nLIMIT many"]) {
    const invalid = renderEdit(query);
    assert.match(invalid, /role="alert"/);
    assert.match(invalid, /<button[^>]+disabled=""[^>]*>Save changes/);
  }

  let search = "BOOK";
  const Picker = await component("DataviewIcons", {
    react: { useState: initial => [initial === null ? search : initial, () => {}], useLayoutEffect() {} },
  }, "DataviewIconSelect");
  const render = () => renderToStaticMarkup(createElement(Picker, { value: "Book" }));
  assert.match(render(), /role="option" aria-selected="true"[^>]*>.*Book/);
  assert.doesNotMatch(render(), /Calendar/);
  search = "xyzzy";
  assert.match(render(), /No matching icons/);
});

test("a Dataview rail panel renders only live query matches with its own result IDs", async () => {
  const { DataviewPanel, DataviewPanelResults } = await component("SideViews", {
    "./DataviewHelp": { DataviewHelp: () => null },
  }, null);
  const { buildNote } = libraries["@/lib/wiki-index"];
  const notes = [buildNote("Inbox.md", "/vault/Inbox.md", "# Inbox", 1)];
  const props = { notes, current: null, onOpen() {} };
  const editor = renderToStaticMarkup(createElement(DataviewPanel, props));
  assert.match(editor, /Create Panel from Dataview/);
  assert.doesNotMatch(editor, /type="search"|>\.md</);
  const render = notes => renderToStaticMarkup(createElement(DataviewPanelResults, {
    ...props, notes, custom: true, id: "wiki-dataview-reading", query: 'LIST\nFROM "Books"',
  }));
  assert.match(render(notes), /No matches/);
  const books = ["Dune.md", "Emma.mdx", "Persuasion.markdown"].map(name => buildNote("Books/" + name, "/vault/Books/" + name, "", 2));
  const updated = render([...notes, ...books]);
  assert.match(updated, /type="search".*id="wiki-dataview-reading-results"/);
  assert.match(updated, /id="wiki-dataview-reading-table-row-0"[^>]*>.*Dune<\/span>.*>\.md<\/span>/);
  assert.match(updated, />\.mdx<\/span>/);
  assert.match(updated, />\.markdown<\/span>/);
  assert.doesNotMatch(updated, /Inbox|textarea|Run query/);
  const table = renderToStaticMarkup(createElement(DataviewPanelResults, {
    ...props, notes: books, custom: true, id: "wiki-dataview-table", query: "TABLE file.name\nGROUP BY file.folder",
  }));
  assert.match(table, />Books<\/p>/);
  assert.match(table, />Emma<\/button><\/td><td[^>]*>\.mdx<\/td>/);
});

test("Modules lists every rail icon, including hidden entries and the fixed Settings action", async () => {
  const mocks = {
    "./ActivityRail": await component("ActivityRail", {
      "./DataviewIcons": await component("DataviewIcons", {}, null),
    }, null),
    "./settings": await import("../components/Wiki/settings.ts"),
    "../Settings/SettingsSwitch": { SettingsSwitch: await component("../Settings/SettingsSwitch", {}, "SettingsSwitch") },
  };
  const Modules = await component("ModuleSettings", mocks);
  const find = await component("ModuleSettings", mocks, "matchingModules");
  const { DEFAULT_VAULT_WORKSPACE: w, WIKI_RAIL_ITEMS } = libraries["@/lib/wiki-vault"];
  const rails = {
    dataviewPanels: [],
    hidden: ["graph", "settings"],
    left: { order: w.leftOrder, topCount: w.leftTopCount },
    right: { order: w.rightOrder, topCount: w.rightTopCount },
  };
  const render = query => renderToStaticMarkup(createElement(Modules, { rails, items: find(query, rails.dataviewPanels) }));
  const html = render("");
  assert.equal(html.match(/role="switch"/g).length, WIKI_RAIL_ITEMS.length + 1);
  assert.equal(html.match(/<select /g).length, WIKI_RAIL_ITEMS.length);
  assert.match(html, /id="wiki-module-files-switch"[^>]*checked=""/);
  assert.doesNotMatch(html, /id="wiki-module-(graph|settings)-switch"[^>]*checked=""/);
  assert.equal(html.match(/aria-label="Reorder [^"]+"/g)?.length, WIKI_RAIL_ITEMS.length);
  assert.match(html, /aria-label="Reorder Graph"/);
  assert.doesNotMatch(html, /aria-label="Reorder Settings"|id="wiki-module-\w+-(up|down)"/);
  const filtered = render("module broken links");
  assert.match(filtered, /id="wiki-module-broken-switch"/);
  assert.doesNotMatch(filtered, /aria-label="Reorder /);
  assert.doesNotMatch(filtered, /id="wiki-module-files-switch"/);
  assert.match(filtered, /Show all to reorder/);
  const panel = { id: "dataview-books", name: "Reading queue", icon: "Book", query: "LIST" };
  rails.dataviewPanels.push(panel);
  rails.left.order = [...w.leftOrder, panel.id];
  assert.match(render("reading queue"), /aria-label="Reading queue position"/);
  assert.match(render(""), /aria-label="Reorder Reading queue"/);
});

test("vault shortcuts support search, recording, conflict checks, clearing and reset", async () => {
  const find = await component("ShortcutSettings", {}, "matchingShortcuts");
  let value = {};
  const rows = find("", value);
  assert.equal(find("delete file", value)[0].id, "delete-file");
  const hooks = [];
  let index;
  const Shortcuts = await component("ShortcutSettings", {
    react: {
      useState(initial) {
        const i = index++;
        return [hooks[i] ?? initial, next => { hooks[i] = next; }];
      },
      useEffect() {},
    },
  });
  function control(id) {
    index = 0;
    function visit(node) {
      if (Array.isArray(node)) return node.map(visit).find(Boolean);
      if (node?.props?.id === "wiki-shortcut-delete-file-" + id) return node.props;
      if (node?.props?.children) return visit(node.props.children);
    }
    return visit(Shortcuts({ value, items: rows, onChange: next => { value = next; } }));
  }
  function press(code, ctrlKey = false) {
    control("record").onKeyDown({ key: code, nativeEvent: { code, ctrlKey }, preventDefault() {}, stopPropagation() {} });
  }
  control("record").onClick();
  press("KeyN", true);
  assert.match(control("error").children, /New note/);
  press("Escape");
  assert.equal(value["delete-file"], undefined);
  control("record").onClick();
  press("F7");
  assert.equal(value["delete-file"], "F7");
  assert.equal(find("F7", value)[0].id, "delete-file");
  control("record").onClick();
  press("Backspace");
  assert.equal(value["delete-file"], "");
  control("reset").onClick();
  assert.equal(value["delete-file"], undefined);
});

test("Wiki delete follows focus and leaves unrelated fields alone", () => {
  const { wikiShortcutAction } = libraries["@/lib/wiki-shortcuts"];
  const body = { closest: () => null };
  body.ownerDocument = { body };
  const note = { ...body };
  const chat = { ...body };
  const tree = { ...body, closest: selector => selector === "[data-explorer-tree]" };
  const editor = { contains: node => node === note };
  const action = (target, overrides = {}) => wikiShortcutAction("Mod+D", overrides, target, editor);
  assert.equal(action(note), "delete-file");
  assert.equal(action(body), "delete-file");
  assert.equal(action(tree), "delete-selection");
  assert.equal(action(chat), undefined);
  assert.equal(action(tree, { "delete-file": "" }), undefined);
  assert.equal(wikiShortcutAction("F7", { "delete-file": "F7" }, tree, editor), "delete-selection");
});

test("Wiki keys resolve per vault and preserve aliases until a command is rebound", () => {
  const { wikiCommand, wikiChatKey, wikiShortcutProblem } = libraries["@/lib/wiki-shortcuts"];
  const { parseVaultSettings, serializeVaultFile } = libraries["@/lib/wiki-vault"];
  const defaults = parseVaultSettings({}).shortcuts;
  for (const [code, action] of [["KeyD", "delete-file"], ["KeyN", "new-note"], ["KeyW", "close-tab"], ["KeyS", "save-note"],
    ["KeyO", "quick-switcher"], ["BracketLeft", "nav-back"], ["Tab", "next-tab"]]) {
    assert.equal(wikiCommand(wikiChatKey({ ctrlKey: true, code }), defaults), action);
  }
  assert.ok(wikiShortcutProblem("new-note", "D", defaults));
  assert.ok(wikiShortcutProblem("new-note", "Mod+O", defaults));
  const shortcuts = { "new-note": "Mod+W", "close-tab": "Mod+N", "delete-file": "", "quick-switcher": "F8" };
  const stored = parseVaultSettings(JSON.parse(serializeVaultFile(parseVaultSettings({ shortcuts }))));
  assert.deepEqual(stored.shortcuts, shortcuts);
  assert.equal(wikiCommand("Mod+W", stored.shortcuts), "new-note");
  assert.equal(wikiCommand("Mod+D", stored.shortcuts), undefined);
  assert.equal(wikiCommand("Mod+O", stored.shortcuts), undefined);
  assert.equal(wikiCommand("Mod+D", defaults), "delete-file");
  assert.deepEqual(parseVaultSettings({ shortcuts: { "new-note": "Mod+S", "delete-file": "D", "close-tab": 3 } }).shortcuts, {});
});

test("the Wiki sidebar preview scales folder icons and compact rows with text and zoom", async () => {
  let percent = 100;
  const Preview = await component("SettingsDialog", {
    "@/lib/tree-style": await import("./tree-style.ts"),
    "@/lib/zoom": { ...await import("./zoom.ts"), useZoomLevel: () => percent },
    "@/lib/appearance": { THEMES: [] },
    "./settings": await import("../components/Wiki/settings.ts"),
  }, "AppearancePreview");
  for (const [sidebarFontSize, sidebarRowHeight, zoom, icon, row] of [
    [13, 22, 100, 14, 22], [10, 14, 100, 11, 14], [18, 14, 100, 19, 22], [10, 14, 150, 16.5, 21],
  ]) {
    percent = zoom;
    const settings = libraries["@/lib/wiki-vault"].parseVaultSettings({ sidebarFontSize, sidebarRowHeight });
    const html = renderToStaticMarkup(createElement(Preview, { settings }));
    const folder = html.match(/<svg[^>]*id="wiki-settings-preview-Projects-icon"[^>]*>/)?.[0];
    assert.ok(folder?.includes('width="' + icon + '"') && folder.includes('height="' + icon + '"'), html);
    const project = html.match(/<div id="wiki-settings-preview-Projects"[^>]*>/)?.[0];
    assert.ok(project?.includes("height:" + row + "px"), html);
    assert.doesNotMatch(html, /background-image:/);
    assert.doesNotMatch(html, /tree-folder-bg/);
    assert.doesNotMatch(html, /wiki-settings-preview-Projects-count/);
    const enabled = renderToStaticMarkup(createElement(Preview, { settings: { ...settings, folderLines: true, folderBackgroundColors: true, showFolderCounts: true } }));
    assert.match(enabled, /id="wiki-settings-preview-Projects-count"[^>]*>\d+<\/span>/);
    assert.equal(enabled.match(/tree-folder-bg/g)?.length, 2);
    assert.match(enabled, /id="wiki-settings-preview-Projects"[^>]*--tree-indent:calc\(0 \* var\(--explorer-indent\)\)/);
    assert.match(enabled, /id="wiki-settings-preview-Journal"[^>]*--tree-indent:calc\(1 \* var\(--explorer-indent\)\)/);
    assert.doesNotMatch(enabled, /id="wiki-settings-preview-Projects"[^>]*background-image:/);
    assert.match(enabled, /id="wiki-settings-preview-Journal"[^>]*background-image:/);
  }
});

test("files and folders at every depth share their root folder's background", async () => {
  const { createFolderBackgrounds } = await import("./tree-style.ts");
  const backgroundFor = createFolderBackgrounds([
    { relativePath: "Templates", kind: "folder" },
    { relativePath: "University", kind: "folder" },
    { relativePath: "Index.md", kind: "file" },
  ]);
  const root = backgroundFor("Templates");
  assert.ok(root);
  for (const path of ["Templates/Overview.md", "Templates/scripts", "Templates/scripts/tool.js", "Templates/courses/content/Outline.md"]) {
    assert.deepEqual(backgroundFor(path), root);
  }
  assert.notDeepEqual(backgroundFor("University"), root);
  assert.equal(backgroundFor("Index.md"), undefined);
});

test("App theme previews every palette in the active color mode and selects a theme by id", async () => {
  const config = await import("../components/Wiki/settings.ts");
  const appearance = await import("./appearance.ts");
  const runtime = await import("react/jsx-runtime");
  const actions = new Map();
  const Row = await component("SettingsDialog", {
    "react/jsx-runtime": { ...runtime, jsxs(type, props, key) {
      if (type === "button") actions.set(props.id, props.onClick);
      return runtime.jsxs(type, props, key);
    } },
    "@/lib/appearance": appearance,
    "./settings": config,
  }, "AppSettingRow");
  const names = appearance.THEMES.map(theme => theme.label).join(" ");
  const field = config.visibleWikiSettings("app", "Modern Dark", names)[0].fields[0];
  let patch;
  for (const colorMode of ["light", "dark", "system"]) {
    const html = renderToStaticMarkup(createElement(Row, {
      field, appearance: { theme: "nord", colorMode }, onChange: change => { patch = change; },
    }));
    assert.equal(actions.size, appearance.THEMES.length);
    assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
    for (const theme of appearance.THEMES) {
      const id = "wiki-settings-theme-" + theme.id;
      const button = html.split('id="' + id + '"')[1].split("</button>")[0];
      assert.ok(button.includes('aria-pressed="' + (theme.id === "nord") + '"'));
      assert.ok(button.includes(theme.label));
      for (const color of Object.values(theme.swatch[appearance.resolveMode(colorMode)])) {
        assert.ok(button.includes(color), theme.label + " " + colorMode);
      }
    }
  }
  actions.get("wiki-settings-theme-moderndark")();
  assert.deepEqual({ ...patch }, { theme: "moderndark" });
});

test("only attachment and template settings search the active vault and update their own path", async () => {
  const config = await import("../components/Wiki/settings.ts");
  let picker, changed;
  const Row = await component("SettingsDialog", {
    "@/lib/appearance": { THEMES: [] },
    "../Settings/VaultFolderCombobox": { VaultFolderCombobox: props => { picker = props; return null; } },
    "./settings": config,
  }, "SettingRow");
  const settings = libraries["@/lib/wiki-vault"].parseVaultSettings({});
  for (const field of config.wikiSettingsSections.flatMap(section => section.fields).filter(field => field.folder)) {
    picker = null;
    renderToStaticMarkup(createElement(Row, { field, settings, vaultPath: "C:/Demo", onChange: next => { changed = next; } }));
    if (field.key !== "attachmentFolder" && field.key !== "templatesFolder") {
      assert.equal(picker, null);
      continue;
    }
    assert.equal(picker.vaultPath, "C:/Demo");
    assert.equal(picker.value, settings[field.key]);
    assert.equal(picker.attachments, field.key === "attachmentFolder");
    picker.onChange("Work/Shared");
    assert.deepEqual({ ...changed }, { ...settings, [field.key]: "Work/Shared" });
  }
});

test("folder search keeps nested paths, permits custom destinations and excludes files and vault internals", async () => {
  const search = await component("../Settings/VaultFolderCombobox", {
    "@/lib/wiki-links": await import("./wiki-links.ts"),
    "@/lib/wiki-path-search": {
      vaultMentionSearch: async (root, query, kind) => {
        assert.equal(root, "C:/Demo");
        assert.equal(kind, "folders");
        return query === "media" ? [{ path: "Work/Media" }, { path: ".ce-ade-vault/media" }] : [];
      },
    },
    "@/lib/workbench-client": { statPath: async (_, path) => ({ exists: path === "Note.md", folder: false }) },
  }, "searchFolders");
  const find = (query, attachments = true) => search("C:/Demo", query, attachments);
  assert.deepEqual(Array.from((await find("media")).paths), ["Work/Media"]);
  assert.equal((await find("New\\Images/")).custom, "New/Images");
  assert.equal((await find("Notes [old]", false)).custom, "Notes [old]");
  for (const query of ["Note.md", "../outside", "D:\\outside", ".ce-ade-vault", "Notes [old]"]) {
    const result = await find(query);
    assert.ok(result.message);
    assert.equal(result.paths.length, 0);
    assert.equal(result.custom, undefined);
  }
});

test("Appearance shows a labeled full-width placeholder for each unset editor width", async () => {
  const config = await import("../components/Wiki/settings.ts");
  const Row = await component("SettingsDialog", {
    "@/lib/appearance": { THEMES: [] },
    "./settings": config,
  }, "SettingRow");
  const fields = config.visibleWikiSettings("appearance", "max editor width")[0].fields;
  assert.equal(fields.length, 4);
  for (const field of fields) {
    const render = width => renderToStaticMarkup(createElement(Row, {
      field, settings: libraries["@/lib/wiki-vault"].parseVaultSettings({ [field.key]: width }),
    }));
    const id = "wiki-settings-" + field.id;
    const blank = render(null);
    assert.ok(blank.includes('for="' + id + '"') && blank.includes('<input id="' + id + '"'), blank);
    assert.match(blank, /placeholder="Full width"[^>]*value=""/);
    assert.match(render(900), /value="900"/);
  }
});

test("note actions insert Markdown blocks, offer vault components only in MDX, and respect trash settings", async () => {
  const state = [];
  const actions = new Map();
  const inserted = [];
  let index, loads = 0, deleted = 0;
  const Actions = await component("NoteActions", {
    react: {
      useRef: current => ({ current }),
      useEffect: effect => effect(),
      useState(initial) {
        const key = index++;
        return [state[key] ?? initial, next => { state[key] = next; }];
      },
    },
    "@/lib/wiki-templates": await import("./wiki-templates.ts"),
    "./VaultComponent": { listVaultComponents: async () => { loads++; return [{ name: "Card.tsx" }]; } },
    "../ContextMenu": {
      ContextMenu: ({ children }) => children, ContextMenuSeparator: () => null,
      ContextMenuItem: ({ label, onClick, disabled }) => { if (!disabled) actions.set(label, onClick); return null; },
    },
  });
  function render(path, useTrash = true) {
    index = 0;
    actions.clear();
    const tree = Actions({
      path, root: "/vault", paneId: "left", editable: true, useTrash,
      onInsert: text => inserted.push(text), onDelete: () => deleted++,
    });
    renderToStaticMarkup(tree);
    return tree.props.children[0].props;
  }
  const currentTarget = { getBoundingClientRect: () => ({ right: 100, bottom: 24 }) };
  render("A.md").onKeyDown({ key: "ArrowDown", preventDefault() {}, currentTarget });
  render("A.md");
  assert.ok(actions.has("Move to trash"));
  actions.get("Add component")();
  render("A.md");
  assert.equal(loads, 0);
  actions.get("Checklist")();
  assert.equal(render("A.md")["aria-expanded"], false);
  render("B.mdx").onClick({ currentTarget });
  render("B.mdx");
  actions.get("Add component")();
  render("B.mdx");
  await Promise.resolve();
  render("B.mdx");
  actions.get("Card")();
  assert.deepEqual(inserted, ["- [ ] Task", "<Card />"]);
  render("B.mdx").onClick({ currentTarget });
  render("B.mdx", false);
  actions.get("Delete note")();
  assert.equal(deleted, 1);
});

test("Split opens both views, then the active button and note menu flip them in place", async () => {
  const state = [];
  let index, view = "source";
  const react = {
    useLayoutEffect() {}, useRef: current => ({ current }),
    useState(initial) {
      const i = index++;
      const value = state[i] ?? initial;
      return [value, next => { state[i] = typeof next === "function" ? next(value) : next; }];
    },
  };
  const NoteActions = await component("NoteActions", {
    react, "@/lib/wiki-templates": await import("./wiki-templates.ts"),
  });
  const Editor = await component("NoteEditor", {
    react, "./NoteActions": { NoteActions },
    "@/lib/media-types": { mediaInfo: () => null },
    "@/lib/wiki-links": await import("./wiki-links.ts"),
  });
  const views = [];
  function render() {
    index = 0;
    const tree = Editor({
      paneId: "test", view, settings: {}, doc: { path: "a.md", file: { text: "" }, draft: "edit" },
      onView(next) { views.push(next); view = next; },
    });
    const controls = new Map();
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props) return;
      if (node.type === NoteActions || node.type?.name === "EditorBody") return visit(node.type(node.props));
      if (node.props.id) controls.set(node.props.id, node.props);
      visit(node.props.children);
    }
    visit(tree);
    return {
      split: controls.get("wiki-view-split-test"), body: controls.get("wiki-editor-body-test"),
      divider: controls.get("wiki-split-resize-test"), menu: controls.get("wiki-note-actions-test"),
      flip: controls.get("wiki-note-actions-test-flip"),
    };
  }
  const open = { currentTarget: { getBoundingClientRect: () => ({ right: 100, bottom: 24 }) } };
  render().menu.onClick(open);
  assert.equal(render().flip, undefined);
  render().menu.onClick(open);
  render().split.onClick();
  const normal = render();
  assert.equal(normal.split.title, "Flip sides");
  assert.equal(normal.divider.invert, false);
  normal.split.onClick();
  const swapped = render();
  assert.match(swapped.body.className, /order-first/);
  assert.equal(swapped.divider.invert, true);
  swapped.menu.onClick(open);
  assert.equal(render().flip.label, "Flip sides");
  render().flip.onClick();
  assert.equal(render().menu["aria-expanded"], false);
  assert.equal(render().body.className, normal.body.className);
  assert.deepEqual(views, ["split"]);
});

test("each Wiki view centers its own width or fills the editor when cleared", async () => {
  const Editor = await component("NoteEditor", {
    "./NoteActions": { NoteActions: await component("NoteActions", {
      "@/lib/wiki-templates": await import("./wiki-templates.ts"),
    }) },
    "../Splitter": { Splitter: await component("../Splitter", { "../lib/cn": libraries["@/lib/cn"] }, "Splitter") },
    "@/lib/media-types": { mediaInfo: () => null },
    "@/lib/wiki-links": await import("./wiki-links.ts"),
    "@/lib/zoom": { useZoomLevel: () => 100 },
    "@/lib/stores/settings": { useSettings: () => ({}) },
    "./VaultFiles": { VaultFiles: createContext({ matches: [] }) },
    "./NotePreview": { NotePreview: () => "note preview" },
  });
  const doc = { path: "/notes/example.md", file: { text: "" }, draft: "" };
  const settings = libraries["@/lib/wiki-vault"].parseVaultSettings({
    showProperties: false, liveMaxWidth: 720, previewMaxWidth: 800, sourceMaxWidth: 960, splitMaxWidth: 1440,
  });
  const breadcrumb = path => {
    const html = renderToStaticMarkup(createElement(Editor, {
      doc: { ...doc, path }, root: "C:\\notes", paneId: "test", view: "preview", settings, notes: [],
    }));
    const trail = html.match(/<nav id="wiki-breadcrumb-test"[^>]*>(.*?)<\/nav>/)?.[1];
    return trail?.replace(/<[^>]+>/g, "");
  };
  assert.equal(breadcrumb("C:\\notes\\Business\\Finance\\Mergers.markdown"), "Business / Finance / Mergers");
  assert.equal(breadcrumb("C:\\notes\\Overview.md"), "Overview");
  assert.equal(breadcrumb("D:\\other\\External.md"), "External");
  for (const [view, width] of [["live", 45], ["preview", 50], ["source", 60], ["split", 90]]) {
    const render = options => renderToStaticMarkup(createElement(Editor, { doc, paneId: "test", view, settings: options, notes: [] }));
    const html = render(settings);
    const body = html.match(/<div id="wiki-editor-body-test"[^>]*>/)?.[0];
    assert.match(html, /wiki-view-split-test.*aria-label="Note actions"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/);
    assert.ok(body?.includes("mx-auto") && body.includes("max-width:" + width + "rem"), html);
    const divider = html.match(/<div id="wiki-split-resize-test"[^>]*>/)?.[0];
    assert.equal(!!divider, view === "split");
    if (divider) {
      assert.match(divider, /role="separator".*aria-orientation="vertical".*tabindex="0"/i);
      assert.ok(html.indexOf("wiki-text-test") < html.indexOf(divider) && html.indexOf(divider) < html.indexOf("note preview"));
    }
    assert.doesNotMatch(render({ ...settings, [view + "MaxWidth"]: null }), /wiki-editor-body-test"[^>]*max-width/);
  }
});

test("Wiki document and graph tabs use their own font, height and width limit", async () => {
  const settings = { tabFontSize: 16, tabHeight: 48, tabMaxWidth: 256 };
  const Tabs = await component("NoteEditor", {
    "@/lib/wiki-links": await import("./wiki-links.ts"),
    "@/lib/wiki-tab-drag": { useWikiStripDrop: () => null, useWikiTabDragging: () => false },
  }, "WorkspaceTabs");
  const path = "/notes/A long title for a wiki document.md";
  const paths = [path, libraries["@/lib/wiki-layout"].GRAPH_TAB];
  const renderTabs = () => renderToStaticMarkup(createElement(Tabs, { settings, paneId: "test", paths, active: path, docs: [] }));
  const html = renderTabs();
  assert.match(html, /role="tablist"[^>]*height:3rem/);
  assert.equal(html.match(/font-size:1rem/g)?.length, 2);
  assert.equal(html.match(/max-width:16rem/g)?.length, 2);
  assert.ok(html.includes('title="' + path + '"'));
  assert.match(html, /id="wiki-tab-label-test-0"[^>]*>A long title for a wiki document<\/span>/);
  assert.ok(html.includes('title="Graph"'));
  Object.assign(settings, { tabFontSize: 20, tabHeight: 28, tabMaxWidth: 96 });
  const compact = renderTabs();
  assert.match(compact, /role="tablist"[^>]*height:1.75rem/);
  assert.match(compact, /font-size:1.25rem/);
  assert.match(compact, /max-width:6rem/);
  assert.equal(compact.match(/data-wiki-tab-close/g)?.length, 2);
});

test("Breadcrumb folders open their vault paths and rename targets only filenames and eligible tabs", async () => {
  let menu = null;
  const mocks = {
    react: {
      useEffect() {}, useLayoutEffect() {}, useImperativeHandle() {}, useRef: current => ({ current }),
      useState: initial => initial === null ? [menu, value => { menu = value; }] : [initial, () => {}],
    },
    "@/lib/wiki-tab-drag": { useWikiStripDrop: () => null },
    "@/lib/media-types": { mediaInfo: () => null },
    "@/lib/wiki-links": await import("./wiki-links.ts"),
  };
  const Tabs = await component("NoteEditor", mocks, "WorkspaceTabs");
  const Editor = await component("NoteEditor", mocks);
  const paths = ["/notes/A.md", "/notes/sub/B.md", "/notes/C.txt", libraries["@/lib/wiki-layout"].GRAPH_TAB, "/other/D.md"];
  const renamed = [];
  const props = { root: "/notes", paneId: "test", settings: {} };
  const tabs = () => Tabs({ ...props, paths, active: paths[0], docs: [], onRename: path => renamed.push(path) });
  function find(node, id) {
    if (Array.isArray(node)) return node.map(child => find(child, id)).find(Boolean);
    if (node?.props?.id === id) return node.props;
    if (node?.props?.children) return find(node.props.children, id);
  }
  function renameItem(index) {
    tabs().props.children[0][index].props.onOpenMenu(paths[index], 10, 20);
    return find(tabs(), "wiki-tab-menu-rename-test");
  }
  renameItem(1).onClick();
  assert.equal(menu, null);
  renameItem(2).onClick();
  assert.equal(renameItem(3), undefined);
  assert.equal(renameItem(4), undefined);
  menu = null;
  const doc = { path: paths[0], file: { text: "" }, draft: "edits" };
  const editor = Editor({ ...props, doc, view: "preview", onRename: () => renamed.push(doc.path) });
  const name = find(editor, "wiki-editor-name-test");
  assert.equal(name["aria-label"], "Rename A.md");
  name.onClick();
  assert.deepEqual(renamed, [paths[1], paths[2], paths[0]]);
  const opened = [];
  const breadcrumb = path => Editor({
    ...props, doc: { ...doc, path }, view: "preview", onOpenFolder: folder => opened.push(folder),
  });
  const nested = breadcrumb("/notes/Business/Finance/Mergers.md");
  const first = "wiki-breadcrumb-folder-test-0";
  find(nested, first).onClick();
  find(nested, "wiki-breadcrumb-folder-test-1").onClick();
  assert.deepEqual(opened, ["Business", "Business/Finance"]);
  assert.equal(find(editor, first), undefined);
  assert.equal(find(breadcrumb("/other/folder/D.md"), first), undefined);
});

test("Wiki close shortcut targets the explicit tab selection before the active tab", async () => {
  let selected = [];
  const anchor = { current: "A.md" };
  const Tabs = await component("NoteEditor", {
    react: {
      ...require("react"),
      useImperativeHandle: (ref, create) => { ref.current = create(); },
      useRef: () => anchor,
      useEffect() {},
      useState: initial => Array.isArray(initial)
        ? [selected, update => { selected = typeof update === "function" ? update(selected) : update; }]
        : [initial, () => {}],
    },
    "@/lib/wiki-tab-drag": { useWikiStripDrop: () => null },
  }, "WorkspaceTabs");
  const closeSelection = { current: null };
  let paths = ["A.md", "B.md", "C.md"];
  let active = paths[0];
  const closed = [];
  const render = () => Tabs({
    settings: {}, paths, active, paneId: "test", docs: [], closeSelection,
    onSelect: path => { active = path; },
    onClose: path => closed.push([path]), onCloseMany: targets => closed.push([...targets]),
  });
  const choose = (index, modifiers) => render().props.children[0][index].props.onChoose(paths[index], modifiers);
  const close = () => { render(); closeSelection.current(); };
  close();
  choose(2, { ctrlKey: true });
  close();
  choose(0, { ctrlKey: true });
  close();
  choose(2, { shiftKey: true });
  close();
  assert.deepEqual(closed, [["A.md"], ["A.md", "C.md"], ["C.md"], paths]);

  const { GRAPH_TAB, closeTabsInLayout } = libraries["@/lib/wiki-layout"];
  paths = ["A.md", "B.md", GRAPH_TAB, "C.md", "D.md", "E.md"];
  choose(3, {});
  choose(1, { shiftKey: true });
  close();
  assert.deepEqual(closed.at(-1), ["B.md", GRAPH_TAB, "C.md"]);
  const remaining = closeTabsInLayout({ kind: "pane", id: "test", active, tabs: paths }, "test", closed.at(-1));
  paths = remaining.tabs;
  active = remaining.active;
  assert.deepEqual(paths, ["A.md", "D.md", "E.md"]);
  choose(2, { shiftKey: true });
  choose(1, { shiftKey: true });
  close();
  assert.deepEqual(closed.at(-1), ["A.md", "D.md"]);
});

test("custom Dataview panels display the chosen icon and name on the active rail", async () => {
  const Rail = await component("ActivityRail", {
    react: { ...require("react"), useSyncExternalStore: (_, snapshot) => snapshot() },
    "@/lib/stores/layout": { useLayout: select => select({ railLabels: true }) },
    "./DataviewIcons": await component("DataviewIcons", {}, null),
  });
  const panel = { id: "dataview-one", name: "Reading queue", icon: "Star", query: "LIST" };
  const rails = {
    hidden: [], dataviewPanels: [panel],
    right: { order: [panel.id], topCount: 1, open: true, active: panel.id },
  };
  const html = renderToStaticMarkup(createElement(Rail, { side: "right", rails }));
  assert.match(html, /aria-label="Reading queue" aria-pressed="true" aria-controls="wiki-right-panel"/);
  assert.match(html, /lucide-star/);
  assert.match(html, />Reading queue<\/span>/);
});

test("the right rail renders each note panel with its own accessible toggle", async () => {
  const Rail = await component("ActivityRail", {
    react: { ...require("react"), useSyncExternalStore: (_subscribe, snapshot) => snapshot() },
    "@/lib/stores/layout": { useLayout: select => select({ railLabels: true }) },
  });
  const { rightOrder: order, rightTopCount: topCount } = libraries["@/lib/wiki-vault"].DEFAULT_VAULT_WORKSPACE;
  for (const label of ["File info", "Backlinks", "Outline", "Outgoing", "Properties", "Recovery"]) {
    const active = label === "File info" ? "fileInfo" : label.toLowerCase();
    const rails = { hidden: [], right: { order, topCount, open: true, active } };
    const html = renderToStaticMarkup(createElement(Rail, { side: "right", rails }));
    const buttons = html.match(/<button [^>]+>/g);
    const selected = buttons.filter(button => button.includes('aria-pressed="true"'));
    assert.equal(selected.length, 1);
    assert.ok(selected[0].includes('aria-label="' + label + '"'));
    assert.ok(selected[0].includes('aria-controls="wiki-right-panel"'));
    assert.doesNotMatch(html, /wiki-toggle-inspector|wiki-right-history|aria-label="History"/);
  }
});

test("an empty Wiki rail can restore icons on either side and keep the menu open", async () => {
  let menu = null;
  const Rail = await component("ActivityRail", {
    react: {
      useRef: current => ({ current }), useEffect() {}, useSyncExternalStore: (_, snapshot) => snapshot(),
      useState: () => [menu, next => { menu = next; }],
    },
    "@/lib/stores/layout": { useLayout: select => select({ railLabels: false }) },
    "../ContextMenu": { ContextMenu: "div", ContextMenuItem: "button" },
  });
  const rails = {
    hidden: ["trash", "settings"],
    left: { order: ["files"], topCount: 1 },
    right: { order: ["trash"], topCount: 0 },
  };
  function renderRail() {
    return Rail({ side: "right", visible: true, rails, onToggleIcon(item) {
      rails.hidden = rails.hidden.includes(item) ? rails.hidden.filter(id => id !== item) : [...rails.hidden, item];
    } });
  }
  function find(id) {
    function visit(node) {
      if (Array.isArray(node)) return node.map(visit).find(Boolean);
      if (node?.props?.id === id) return node.props;
      if (node?.props?.children) return visit(node.props.children);
    }
    return visit(renderRail());
  }
  assert.equal(find("wiki-toggle-trash"), undefined);
  renderRail().props.onContextMenu({ preventDefault() {}, clientX: 20, clientY: 50 });
  assert.equal(find("wiki-rail-option-files")["aria-checked"], true);
  assert.equal(find("wiki-rail-option-settings")["aria-checked"], false);
  const trash = find("wiki-rail-option-trash");
  assert.equal(trash.role, "menuitemcheckbox");
  assert.equal(trash["aria-checked"], false);
  trash.onClick();
  assert.equal(find("wiki-rail-option-trash")["aria-checked"], true);
  find("wiki-toggle-trash").onContextMenu({ preventDefault() {} });
  assert.equal(find("wiki-rail-menu-side-trash").label, "Move to left side");
  assert.equal(find("wiki-rail-menu-center-trash").label, "Move to center");
  find("wiki-rail-option-trash").onClick();
  assert.equal(find("wiki-toggle-trash"), undefined);
  assert.equal(find("wiki-rail-option-trash")["aria-checked"], false);
});

test("window bar routes each action and respects vault shortcut overrides", async () => {
  const calls = [];
  const WindowBar = await component("../WindowBar", {
    react: { useState: value => [value, () => {}], useEffect: () => {} },
    "@/lib/git-client": { newWindow: async () => calls.push("new") },
    "@tauri-apps/api/window": { getCurrentWindow: () => ({
      minimize: async () => calls.push("minimize"),
      toggleMaximize: async () => calls.push("maximize"),
      close: async () => calls.push("close"),
    }) },
  }, "WindowBar");
  function buttons(desktop) {
    const controls = [];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (node?.type === "button") controls.push(node.props);
      if (node?.props) visit(node.props.children);
    }
    visit(WindowBar({ desktop, vault: "Notes", shortcuts: { "quick-switcher": "Mod+J", "command-palette": "" },
      onPalette: mode => calls.push(mode) }));
    return controls;
  }
  const controls = buttons(true);
  assert.deepEqual(controls.map(button => button["aria-label"]),
    ["Search Notes", "Command palette", "New window", "Minimize", "Maximize", "Close"]);
  assert.match(controls[0].title, /J\)/);
  assert.equal(controls[1].title, "Command palette");
  for (const button of controls) button.onClick();
  assert.deepEqual(calls, ["files", "commands", "new", "minimize", "maximize", "close"]);
  assert.deepEqual(buttons(false).map(button => button.disabled), [false, false, true, true, true, true]);
});

const VaultDialog = await component("VaultDialog");
const recent = [];
let picker, picked;
const roots = [];
const created = [];
const WikiWorkspace = await component("WikiWorkspace", {
  "../WindowBar": { WindowBar: () => null },
  "./CommandPalette": { CommandPalette: await component("CommandPalette") },
  "@/lib/recent-vaults": { ...libraries["@/lib/recent-vaults"], readRecentVaults: () => recent },
  "./useVault": { useVault: () => ({ notes: [] }) },
  "@/lib/zoom": { useZoomLevel: () => 100 },
  "./NoteEditor": { isNoteDirty: () => false },
  "@/lib/wiki-completion": { wikiFiles: () => [] },
  "@tauri-apps/plugin-dialog": { open: async () => picked },
  "@/lib/workbench-client": {
    createFolder: async (parent, name) => {
      if (name === "Taken") throw new Error("Already exists");
      created.push([parent, name]);
    },
  },
  "./VaultDialog": {
    VaultDialog(props) {
      picker = props;
      return VaultDialog(props);
    },
  },
});

function render(props) {
  return renderToStaticMarkup(createElement(WikiWorkspace, { visible: true, onRootChange: root => roots.push(root), ...props }));
}

test("ce-wiki launches into its vault picker without a mode switcher", () => {
  assert.equal(render({ visible: false }), "");
  const html = render();
  assert.match(html, /<main .*aria-labelledby="wiki-vault-title"/);
  assert.doesNotMatch(html, /<dialog|aria-modal/);
  assert.match(html, />ce-wiki<\/h1>/);
  assert.match(html, /Select a vault/);
  assert.match(html, /Open vault/);
  assert.match(html, /Create vault/);
  assert.doesNotMatch(html, /wiki-workspace|wiki-left-rail|Close|Cancel/);
  const opening = render({ root: "/notes" });
  assert.match(opening, /Opening vault/);
  assert.doesNotMatch(opening, /<button|wiki-workspace/);
});

test("a new window offers recent vaults without reopening the first window's vault", t => {
  recent.push("/notes/Workshop");
  t.after(() => { recent.length = 0; });
  assert.match(render(), /Opening vault/);
  const search = render({ restoreLastVault: false, palette: "files" });
  assert.match(search, /Select a vault/);
  assert.match(search, /wiki-palette-label-\d+"[^>]*>Workshop</);
  const commands = render({ restoreLastVault: false, palette: "commands" });
  assert.match(commands, /Open recent vault: Workshop/);
  assert.doesNotMatch(commands, /New note|Close vault/);
});

test("canceling the picker and failed creation keep the root unset, then creation opens the new folder", async () => {
  render();
  picked = null;
  await picker.onOpen();
  await picker.onOpen("Drafts");
  picked = "/notes";
  await picker.onOpen("Taken");
  assert.deepEqual(roots, []);
  await picker.onOpen("Drafts");
  await picker.onOpen();
  assert.deepEqual(created, [["/notes", "Drafts"]]);
  assert.deepEqual(roots, ["/notes/Drafts", "/notes"]);
});
