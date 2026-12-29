# ce-wiki

ce-wiki is a Windows desktop app for a folder of Markdown notes. Open a vault, follow wiki links and backlinks, search your notes, and keep several documents open in tabs. The Agent panel can use the current note as context and make edits. Review a run and undo individual files or the whole run.

## Run locally

Install Node.js, pnpm, Rust with the MSVC toolchain, Microsoft C++ Build Tools and the WebView2 runtime. From the repository root run

~~~powershell
pnpm install
pnpm tauri dev
~~~

The desktop command starts Vite on port 1435. Run `pnpm dev` by itself only for a browser preview of the welcome screen. Local folders, file watching and agent sessions require the desktop application.

### Rust cache maintenance

Run **Quick Clean** from the Tasks panel to remove Rust incremental caches and abandoned temporary archives of any age. The next build recompiles affected code. Compiled dependencies, executables and installers stay in place. **Cargo Clean** removes the entire Cargo target directory.

**Run Dev** and **Run Dev Hidden** check one minute after startup and then hourly. At most once every 24 hours, they remove caches and archives that have gone seven days without any changes inside them. The timer stops with the dev server. The last successful sweep is recorded in `src-tauri/target/.ce-wiki-cache-maintenance`.

Both modes stay inside this checkout's `src-tauri/target`, including the debug and release profiles and any existing Provider Gate and agent CLI test debug profiles. They skip linked directories. If Cargo is busy, Quick Clean asks you to retry and automatic cleanup waits for the next check.

## Debug feedback MCP

Start **Run Dev Hidden** in ce-ade or use **Run Dev** to show the same window. Start a new agent chat after adding `.ce-ade/mcp.json` so it discovers the **ce-wiki** server. Other MCP clients can run `node mcp/dev-server.mjs` from the repository root over stdio.

The debug app listens on `127.0.0.1:1436` (`ce-wiki-passage-port`). The stdio server reads the per-run token from `src-tauri/target/ce-wiki-dev.json`. Keep that file private. The embedded browser blocks loopback URLs on ports 1435 and 1436. Release builds omit the debug bridge.

- `app_status` reports the process, viewport, readiness and snapshot age.
- `workspace` reports vault and note paths, unsaved files, panels and dialogs.
- `ui_tree` lists visible elements with IDs and accepts an optional `idPrefix`.
- `console` reports recent warnings, errors and unhandled rejections.
- `screenshot` captures the Windows webview as a PNG, including visible note content.

These tools are read-only. They inspect the main window or another wiki window if the main one has closed. Run `node --test mcp/dev-server.test.mjs` to check discovery. Set `CE_WIKI_TEST_LIVE=1` with a running debug window to include live checks.

## Start a vault

- Choose **Open vault** to use an existing folder or create a new vault from the welcome screen.
- Create a note and type `[[` to link it to another note. Use the command palette to find actions and shortcuts.
- For AI assistance, install and sign into the CLI for your selected provider separately. The default is Codex. Review the selected attachments and permissions before sending a prompt to the provider.

Notes stay in their existing folders. ce-wiki reuses the `.ce-ade-vault` directory for vault settings, workspace state, rules, skills and recovery data. Include that directory when backing up a vault. Avoid editing the same vault in two apps at once.

The app uses its own profile. Existing ce-ade preferences and agent sessions are separate. Windows settings default to `%LOCALAPPDATA%\ce-wiki\config\ce-wiki.json` and development builds use `%LOCALAPPDATA%\ce-wiki-dev\config\ce-wiki.json`.

## Verify changes

~~~powershell
pnpm run ts:check
pnpm test
pnpm build
cargo check --tests --manifest-path src-tauri/Cargo.toml
cargo test --lib --manifest-path src-tauri/Cargo.toml -- vault::
~~~

`pnpm build` compiles the frontend. The Rust vault tests exercise indexing, search, file boundaries and recovery.
