# ce-wiki

ce-wiki is a Windows desktop app for a folder of Markdown notes. Open a vault, follow wiki links and backlinks, search your notes, and keep several documents open in tabs. The Agent panel can use the current note as context and make edits. Review a run and undo individual files or the whole run.

## Run locally

Install Node.js, pnpm, Rust with the MSVC toolchain, Microsoft C++ Build Tools and the WebView2 runtime. From the repository root run

~~~powershell
pnpm install
pnpm tauri dev
~~~

The desktop command starts Vite on port 1432. Run `pnpm dev` by itself only for a browser preview of the welcome screen. Local folders, file watching and agent sessions require the desktop application.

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
