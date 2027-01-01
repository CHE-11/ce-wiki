# ce-wiki

ce-wiki turns a folder on your Windows PC into a personal wiki. Connect Markdown notes with `[[wiki links]]`, search across them, and open PDFs, images, and videos in neighboring tabs. Your files stay where they are.

The optional **Chat** panel uses Vercel AI Gateway to answer questions about your notes. You can approve changes, review them and undo them.

## Project goals

- Make everyday editing simple and mistakes easy to undo.
- Retain full control over the design and behavior of the interface.
- Build AI tools directly into ce-wiki so we can control how agents read and edit notes without relying on third-party extensions.

> AI generated the rest of this README.

## Start a vault

A **vault** is a folder on your computer. Choose **Open vault** to use an existing folder, or choose **Create vault**, enter a name, and pick a location.

1. Use `Ctrl+N` to create notes. Once you have two, type `[[` in one and select the other from the suggestions.
2. Follow the link and open **Backlinks** to see which notes point to the one you're reading. Open **Graph** to explore connections across the vault.
3. Press `Ctrl+P` to find a note by name or `Ctrl+Shift+F` to search note contents. Open the command palette with `Ctrl+Shift+P` to find more actions.

### Work with notes

- **Edit and read.** Press `Ctrl+E` to cycle through Live Preview, Reading, Source, and Split. Split shows the source and rendered note side by side. To compare two different notes, use **Split right** or **Split down**.
- **Organize.** Add tags and properties to notes. Use **Dataview** to list or group notes by those fields. Open **Columns and syntax** in the panel for examples.
- **Find gaps.** Use **Broken links** to find unresolved links and **Orphans** to find disconnected notes.
- **Customize.** Press `Ctrl+,` to change the appearance, keyboard shortcuts, editor, and autosave settings.

ce-wiki treats `.md`, `.markdown`, and `.mdx` files as notes. You can also edit other text files and preview PDFs and supported image and video formats.

### Use Chat with Vercel AI Gateway

1. Open **Chat** and enter your Vercel AI Gateway API key. Choose **Save key**, then **Choose model**. Pick a model that supports tool calls. Use **Manage key** to replace or remove your key. ce-wiki uses its own entry in Windows Credential Manager or macOS Keychain.
2. Choose **Read** for questions or **Edit** for changes. Search runs on your device. Messages, included note context, attachments, applicable vault rules, skill prompts and tool results are sent through Gateway to the model provider. Review the context chips before sending.
3. Review each proposed change. **Allow this turn** covers creating and updating Markdown notes for this message. Renaming a note or moving it to trash always needs individual approval. The tools can only change existing notes they have read in full, up to 800 lines and about 60 KB.
4. Use **Diff** and **Undo all** on a change receipt to review or revert it. Undo skips notes that have changed since the recorded edit.

Older local chats appear as read-only **History** entries in the chat list. Choose **New Gateway chat** to start a separate conversation. No local provider CLI is required.

### Recover notes and back up a vault

By default, ce-wiki keeps up to 20 earlier versions per note. Open a note and choose **Recovery** to preview or restore a saved version. Use **Trash** to restore deleted notes.

Back up the entire vault, including `.ce-ade-vault/`. This folder holds vault settings, workspace layout, agent rules and skills, custom components, recovery snapshots, and the default trash folder. Avoid editing the same vault in two apps at once.

ce-wiki keeps its preferences and chat history separate from ce-ade. The default Windows settings file is `%LOCALAPPDATA%\ce-wiki\config\ce-wiki.json`. Development builds use `%LOCALAPPDATA%\ce-wiki-dev\config\ce-wiki.json`.

## Development

### Run locally

Install Node.js, pnpm, Rust with the MSVC toolchain, Microsoft C++ Build Tools, and the WebView2 runtime. Run these commands from the repository root.

~~~powershell
pnpm install
pnpm tauri dev
~~~

`pnpm tauri dev` starts Vite on port 1435 and opens the desktop app. Running `pnpm dev` alone gives you a browser preview of the welcome screen. Opening local folders, watching files, and using the Chat panel require the desktop app.

### Verify changes

~~~powershell
pnpm run ts:check
pnpm test
pnpm build
cargo check --tests --manifest-path src-tauri/Cargo.toml
cargo test --lib --manifest-path src-tauri/Cargo.toml -- vault::
~~~

`pnpm run ts:check` checks UI text encoding and TypeScript. `pnpm test` runs the frontend library tests. `pnpm build` builds the frontend only. The Cargo commands check the Rust code and test targets, then run the vault tests for indexing, search, file access, and recovery.

### Inspect the debug window with MCP

In ce-ade, start **Run Dev Hidden** for background testing. **Run Dev** shows the existing debug window or starts a visible one. If you just added `.ce-ade/mcp.json`, start a new agent chat to discover the **ce-wiki** server. Other MCP clients can run `node mcp/dev-server.mjs` from the repository root over stdio.

The debug app listens on `127.0.0.1:1436`. The stdio server reads the per-run token from `src-tauri/target/ce-wiki-dev.json`. Keep that file private. The embedded browser blocks loopback URLs on ports 1435 and 1436. Release builds omit the debug bridge.

- `app_status` reports the process, viewport, readiness and snapshot age.
- `workspace` reports vault and note paths, unsaved files, panels and dialogs.
- `ui_tree` lists visible elements with IDs and accepts an optional `idPrefix`.
- `console` reports recent warnings, errors and unhandled rejections.
- `screenshot` captures the Windows webview as a PNG, including visible note content.

These tools are read-only. They inspect the main window or another wiki window if the main one has closed. Run `node --test mcp/dev-server.test.mjs` to check discovery. Set `CE_WIKI_TEST_LIVE=1` with a running debug window to include live checks.

### Rust cache maintenance

In the ce-ade Tasks panel, **Quick Clean** removes Rust incremental caches and abandoned temporary archives of any age. The next build recompiles affected code. Compiled dependencies, executables, and installers stay in place. **Cargo Clean** removes the entire Cargo target directory.

**Run Dev** and **Run Dev Hidden** check one minute after startup and then hourly until the dev server stops. At most once every 24 hours, they remove caches and archives unchanged for seven days. The last successful sweep is recorded in `src-tauri/target/.ce-wiki-cache-maintenance`.

Quick Clean and automatic maintenance stay inside this checkout's `src-tauri/target`. They cover the debug and release profiles and any existing Provider Gate and agent CLI test debug profiles. They skip linked directories. If Cargo is busy, Quick Clean asks you to retry and automatic maintenance waits for the next check.
