mod agent_cli;
mod agent_permissions;
mod agent_questions;
mod reader_files;
mod agent_questions_mcp;
mod agent_ignore;
mod ignore_files;
mod agent_models;
mod agent_rules;
mod agents;
mod agent_cache;
mod agent_runtime;
mod all_projects;
mod app_settings;
mod settings_backup;
mod app_storage;
mod local_config;
mod agent_transcripts;
mod browser;
mod cli;
mod daemon;
#[cfg(debug_assertions)]
mod dev_feedback;
mod loopback;
mod editor;
mod files;
mod fs_edit;
mod git;
mod index;
mod suggestion_ignore;
mod explorer_ignore;
mod mention_match;
mod mcp_discover;
mod mcp_stdio;
mod project_reader;
mod project_ade;
mod project_identity;
mod plugins;
mod usage;
mod vault;
mod watcher;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::{Emitter, Manager};

pub use agent_questions::MCP_FLAG as QUESTION_MCP_FLAG;
pub use agent_questions_mcp::serve as serve_question_mcp;
pub use project_reader::{MCP_FLAG as PROJECT_READER_FLAG, serve as serve_project_reader};
pub use vault::{MCP_FLAG as VAULT_MCP_FLAG, serve as serve_vault_mcp};

/// Runs this process as the daemon or one of its MCP helpers. False for a normal start.
pub fn headless() -> bool {
    if daemon_headless() {
        return true;
    }
    let has = |flag: &str| std::env::args().any(|arg| arg == flag);
    if has(PROJECT_READER_FLAG) {
        serve_project_reader();
        return true;
    }
    if has(VAULT_MCP_FLAG) {
        serve_vault_mcp();
        return true;
    }
    if has(QUESTION_MCP_FLAG) {
        serve_question_mcp();
        return true;
    }
    false
}

/// Runs this process as the agents' daemon, or as one of its helpers. False for a normal start.
fn daemon_headless() -> bool {
    let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
    let has = |flag: &str| args.iter().any(|arg| arg == flag);
    #[cfg(debug_assertions)]
    if has(daemon::fake::FLAG) {
        daemon::fake::provider();
        return true;
    }
    #[cfg(debug_assertions)]
    if has(agent_cli::VERSIONS_FLAG) {
        agent_cli::print_versions(agents::PROVIDERS);
        return true;
    }
    if let Some(at) = args.iter().position(|arg| arg == agents::GROK_HOOK_FLAG) {
        agents::grok_hook(args.get(at + 1).map(Path::new));
        return true;
    }
    let launch = has(daemon::launch::LAUNCH_FLAG);
    if !launch && !has(daemon::FLAG) {
        return false;
    }
    let home = args.iter().position(|arg| arg == daemon::HOME_FLAG).and_then(|at| args.get(at + 1)).map(PathBuf::from);
    let Some(home) = home.filter(|home| home.is_absolute()) else { return true };
    let result = if launch { daemon::launch::relay(&home) } else { run_daemon(home.clone()) };
    if let Err(error) = result {
        // Nobody reads this process's output.
        let _ = std::fs::write(home.join("daemon-error.txt"), error);
    }
    true
}

fn run_daemon(home: PathBuf) -> Result<(), String> {
    use std::time::Duration;
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    // The folder of an installed copy is named after the build that it was copied from.
    let build = exe.parent().and_then(Path::file_name).map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    #[cfg(debug_assertions)]
    if let Ok(idle) = std::env::var("CE_WIKI_DAEMON_FAKE") {
        let idle_daemon = Duration::from_millis(idle.parse().unwrap_or(60_000));
        let limits = daemon::server::Limits { idle_agent: Duration::from_secs(60), idle_daemon };
        return daemon::server::serve(home, build, Arc::new(daemon::fake::FakeHost), limits);
    }
    let limits = daemon::server::Limits { idle_agent: Duration::from_secs(15 * 60), idle_daemon: Duration::from_secs(60) };
    let host = Arc::new(agents::host::AppHost::new(&home));
    daemon::server::serve(home, build, host, limits)
}

/// Library tests copy this harness to host `--daemon` and the rewritten MCP helpers.
/// The harness has no `main`, so those flags are handled before tests start.
mod test_daemon_boot {
    #[used]
    #[unsafe(link_section = ".CRT$XCU")]
    static BOOT: unsafe extern "C" fn() = boot;

    unsafe extern "C" fn boot() {
        if crate::headless() {
            std::process::exit(0);
        }
    }
}

mod windows;

async fn available_update(app: &tauri::AppHandle) -> Result<Option<tauri_plugin_updater::Update>, String> {
    use tauri_plugin_updater::UpdaterExt;

    let updater = app
        .updater_builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|error| error.to_string())?;
    updater.check().await.map_err(|error| error.to_string())
}

#[tauri::command]
async fn check_app_update(app: tauri::AppHandle) -> Result<Option<String>, String> {
    Ok(available_update(&app).await?.map(|release| release.version))
}

#[tauri::command]
async fn install_app_update(
    app: tauri::AppHandle,
    window: tauri::Webview,
    version: String,
    progress: tauri::ipc::Channel<u8>,
) -> Result<(), String> {
    if cfg!(debug_assertions) || !windows::is_wiki(window.label()) {
        return Err("Install updates from an installed build of ce-wiki.".into());
    }
    // The installer exits the entire process, including other vault windows.
    let check_windows = || {
        if app.windows().keys().any(|label| windows::is_wiki(label) && label != window.label()) {
            return Err("Close other ce-wiki windows before updating.".to_string());
        }
        Ok(())
    };
    check_windows()?;
    let mut update = available_update(&app).await?
        .filter(|release| release.version == version)
        .ok_or("The available release changed. Check for updates again.")?;
    update.timeout = Some(std::time::Duration::from_secs(300));
    let mut downloaded = 0_u64;
    let mut last = 0;
    let bytes = update.download(|chunk, total| {
        downloaded += chunk as u64;
        if let Some(size) = total.filter(|size| *size > 0) {
            let percent = (downloaded * 100 / size).min(99) as u8;
            if percent > last {
                last = percent;
                let _ = progress.send(percent);
            }
        }
    }, || {}).await.map_err(|error| error.to_string())?;
    check_windows()?;
    progress.send(100).map_err(|error| error.to_string())?;
    // Windows exits into the installer, which restarts the app by default.
    update.install(bytes).map_err(|error| error.to_string())?;
    app.restart()
}

#[tauri::command]
async fn app_settings(app: tauri::AppHandle) -> Result<app_settings::AppSettings, String> {
    blocking(move||app_settings::app_settings(&app)).await
}

#[tauri::command]
fn theme_css(app: tauri::AppHandle) -> Result<String, String> {
    app_settings::theme_css(&app)
}

#[tauri::command]
fn patch_app_settings(
    app: tauri::AppHandle,
    patch: app_settings::AppSettingsPatch,
) -> Result<(), String> {
    app_settings::patch_app_settings(&app, patch)?;
    Ok(())
}

#[tauri::command]
async fn workspace_state() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(app_settings::read_workspace_state)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn save_workspace_state(state: serde_json::Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app_settings::write_workspace_state(state))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn standalone_document(path: String, change: Option<cli::DocumentChange>) -> Result<cli::Document, String> {
    spawn_git(move || cli::document(&path, change)).await?
}

#[tauri::command]
fn take_cli_open(window: tauri::Webview) -> Vec<cli::CliOpen> {
    cli::take(window.label())
}

fn reveal_main(window: &tauri::Window) -> tauri::Result<()> {
    window.show()?;
    let _ = window.unminimize();
    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
async fn list_agent_models(refresh: bool) -> Result<Vec<agent_models::AgentModelGroup>, String> {
    agent_models::list_agent_models(refresh).await
}

#[tauri::command]
async fn agent_advertised_models(
    app: tauri::AppHandle,
) -> Result<Vec<agents::SessionModelCatalog>, String> {
    blocking(move || load_advertised_models(&app)).await
}

fn load_advertised_models(app: &tauri::AppHandle) -> Result<Vec<agents::SessionModelCatalog>, String> {
    let mut names: Vec<String> = agents::BUILTIN_AGENTS
        .iter()
        .map(|name| (*name).to_string())
        .collect();
    if let Ok(settings) = crate::app_settings::app_settings(app) {
        for agent in settings.agents.custom_agents {
            let name = agent.name.trim();
            if !name.is_empty() && !names.iter().any(|item| item.eq_ignore_ascii_case(name)) {
                names.push(name.to_string());
            }
        }
    }
    Ok(agents::advertised_session_models(&names))
}

#[tauri::command]
async fn probe_agent_models(agent: String) -> Result<agents::SessionModelCatalog, String> {
    tauri::async_runtime::spawn_blocking(move || agents::probe_agent_models(&agent))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn vault_index_update(app: tauri::AppHandle, root: String, paths: Option<Vec<String>>) -> Result<usize, String> {
    blocking(move || vault::update_index(&app, &root, paths)).await
}

#[tauri::command]
async fn vault_search(app: tauri::AppHandle, root: String, query: String, current: Option<String>, limit: usize) -> Result<Vec<vault::Hit>, String> {
    blocking(move || vault::search(&app, &root, &query, current.as_deref(), limit.clamp(1, 500))).await
}

#[tauri::command]
async fn vault_run_begin(root: String, id: String, label: String, chat: Option<String>) -> Result<(), String> {
    blocking(move || vault::begin(&root, &id, &label, chat)).await
}

#[tauri::command]
async fn vault_run_finish(root: String, id: String, late: bool) -> Result<Option<vault::Run>, String> {
    blocking(move || vault::finish(&root, &id, late)).await
}

#[tauri::command]
async fn vault_run_mark(root: String, paths: Vec<String>) -> Result<(), String> {
    blocking(move || vault::mark(&root, &paths)).await
}

#[tauri::command]
async fn vault_run_undo(root: String, id: String, paths: Option<Vec<String>>) -> Result<vault::Undone, String> {
    blocking(move || vault::undo(&root, &id, paths.as_deref())).await
}

#[tauri::command]
async fn vault_run_list(root: String) -> Result<Vec<vault::Run>, String> {
    blocking(move || vault::list(&root)).await
}

#[tauri::command]
async fn vault_run_text(root: String, id: String, path: String) -> Result<vault::FileText, String> {
    blocking(move || vault::text(&root, &id, &path)).await
}

async fn spawn_git<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn reveal_in_explorer(path: String, open_folder: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if open_folder.unwrap_or_default() {
            files::open_folder(Path::new(&path))
        } else {
            files::reveal_path(Path::new(&path))
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn reveal_change(repo: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let full = fs_edit::project_file(Path::new(&repo), &path)?;
        files::reveal_path(&full)
    })
    .await
    .map_err(|error| error.to_string())?
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn read_text_file(project: String, path: String) -> Result<fs_edit::TextFile, String> {
    blocking(move || fs_edit::read_text_file(Path::new(&project), &path)).await
}

#[tauri::command]
async fn write_text_file(
    project: String,
    path: String,
    text: String,
    encoding: String,
    eol: String,
    expected_mtime_ms: Option<u64>,
) -> Result<fs_edit::WriteResult, String> {
    blocking(move || {
        fs_edit::write_text_file(
            Path::new(&project),
            &path,
            &text,
            &encoding,
            &eol,
            expected_mtime_ms,
        )
    })
    .await
}

#[tauri::command]
async fn read_binary_file(project: String, path: String) -> Result<fs_edit::BinaryFile, String> {
    blocking(move || fs_edit::read_binary_file(Path::new(&project), &path)).await
}

#[tauri::command]
async fn stat_path(project: String, path: String) -> Result<fs_edit::FileStat, String> {
    blocking(move || fs_edit::stat(Path::new(&project), &path)).await
}

#[tauri::command]
async fn folders_present(paths: Vec<String>) -> Result<Vec<bool>, String> {
    blocking(move || Ok(files::folders_present(&paths))).await
}

#[tauri::command]
async fn create_file(project: String, path: String) -> Result<fs_edit::FileStat, String> {
    blocking(move || fs_edit::create_file(Path::new(&project), &path)).await
}

#[tauri::command]
async fn create_folder(project: String, path: String) -> Result<fs_edit::FileStat, String> {
    blocking(move || fs_edit::create_folder(Path::new(&project), &path)).await
}

#[tauri::command]
async fn rename_project_path(
    project: String,
    from: String,
    to: String,
    updates: Option<Vec<fs_edit::ImportUpdate>>,
    replace: Option<bool>,
) -> Result<fs_edit::FileStat, String> {
    blocking(move || match updates {
        Some(edits) if replace == Some(true) => fs_edit::rename_explorer_path(Path::new(&project), &from, &to, edits, true),
        Some(edits) => fs_edit::rename_with_imports(Path::new(&project), &from, &to, edits),
        None => fs_edit::rename_path(Path::new(&project), &from, &to),
    }).await
}

#[tauri::command]
async fn delete_project_path(project: String, path: String) -> Result<(), String> {
    blocking(move || fs_edit::delete_path(Path::new(&project), &path)).await
}

#[tauri::command]
async fn copy_file_paths(paths: Vec<PathBuf>) -> Result<(), String> {
    blocking(move || {
        let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        clipboard.set().file_list(&paths).map_err(|e| e.to_string())
    }).await
}

#[tauri::command]
async fn clipboard_file_paths() -> Result<Vec<PathBuf>, String> {
    blocking(move || {
        let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        match clipboard.get().file_list() {
            Err(arboard::Error::ContentNotAvailable) => Ok(Vec::new()),
            result => result.map_err(|e| e.to_string()),
        }
    }).await
}

#[tauri::command]
async fn import_paths(
    project: String,
    folder: String,
    sources: Vec<String>,
    new_name: Option<String>,
    replace: Option<bool>,
) -> Result<Vec<String>, String> {
    blocking(move || {
        if new_name.is_none() && replace != Some(true) {
            return fs_edit::import_paths(Path::new(&project), &folder, &sources);
        }
        fs_edit::import_explorer_paths(
            Path::new(&project), &folder, &sources, new_name.as_deref(), replace.unwrap_or(false),
        )
    }).await
}

#[tauri::command]
async fn index_project(
    app: tauri::AppHandle,
    project: String,
    force: Option<bool>,
) -> Result<index::IndexStatus, String> {
    blocking(move || {
        if force.unwrap_or(false) {
            index::invalidate_project(Path::new(&project));
        }
        index::index_project(&app, Path::new(&project))
    }).await
}

#[tauri::command]
fn index_status(project: String) -> index::IndexStatus {
    index::index_status(Path::new(&project))
}

#[tauri::command]
async fn explorer_ignore_marks(
    project: String,
    entries: Vec<explorer_ignore::Entry>,
    always_ignore: Option<String>,
) -> Result<Vec<explorer_ignore::Mark>, String> {
    spawn_git(move || explorer_ignore::marks(Path::new(&project), entries, always_ignore.as_deref().unwrap_or_default())).await
}

#[tauri::command]
async fn mention_search(
    project: String,
    query: String,
    kind: index::MentionKind,
    limit: usize,
    recent: Vec<String>,
) -> Result<Vec<index::MentionHit>, String> {
    blocking(move || {
        Ok(index::mention_search(
            Path::new(&project),
            &query,
            kind,
            limit.clamp(1, 500),
            &recent,
        ))
    })
    .await
}

#[tauri::command]
async fn indexed_files(project: String) -> Result<Vec<String>, String> {
    blocking(move || Ok(index::indexed_files(Path::new(&project)).unwrap_or_default())).await
}

#[tauri::command]
async fn watch_project(window: tauri::Webview, app: tauri::AppHandle, project: String) -> Result<(), String> {
    blocking(move || watcher::watch_project(app, window.label(), &project)).await
}

#[tauri::command]
async fn unwatch_project(window: tauri::Webview, project: String) -> Result<(), String> {
    blocking(move || {
        watcher::unwatch_project(window.label(), &project);
        Ok(())
    })
    .await
}

#[tauri::command]
async fn agent_sessions(
    app: tauri::AppHandle,
    project: String,
    agent: String,
    include_closed: Option<bool>,
    index_history: Option<bool>,
) -> Result<Vec<agents::AgentSession>, String> {
    blocking(move || {
        // A settings read failure still lists, so a broken file does not hide chats.
        if let Ok(settings) = app_settings::app_settings(&app) {
            if !app_settings::agent_enabled(&settings.agents, &agent) {
                return Ok(Vec::new());
            }
        }
        let sessions = agents::sessions_with_closed(&project, &agent, include_closed.unwrap_or(false))?;
        if index_history == Some(true) && let Some(root) = agents::page_root(&app) {
            agents::history::schedule(&app,root,&project,&agent,&sessions);
        }
        Ok(sessions)
    })
    .await
}

#[tauri::command]
async fn agent_session_ensure(
    app: tauri::AppHandle,
    project: String,
    agent: String,
    name: String,
    simple: Option<bool>,
) -> Result<agents::AgentSession, String> {
    blocking(move || {
        let chat = agents::backend::Chat { project: &project, agent: &agent, session: &name };
        agents::backend::pick(&app, &chat)?.start(&app, &chat, simple.unwrap_or_default())
    }).await
}

#[tauri::command]
async fn agent_session_summary(
    project: String,
    agent: String,
    name: String,
    record_id: String,
    summary: String,
) -> Result<(), String> {
    blocking(move || agents::set_request_summary(&project, &agent, &name, &record_id, &summary))
        .await
}

#[tauri::command]
async fn agent_session_history(
    app: tauri::AppHandle,
    project: String,
    agent: String,
    name: String,
    limit: u32,
    record_id: Option<String>,
    paged: Option<bool>,
    cursor: Option<serde_json::Value>,
    known: Option<String>,
) -> Result<serde_json::Value, String> {
    blocking(move || {
        if agent == "codex" && let Some(id) = record_id.as_deref().filter(|v|!v.is_empty())
            && let Some(page) = agents::native::history(&app,&project,&name,id,cursor.as_ref(),(paged!=Some(true)).then_some(limit))? {
            return Ok(page);
        }
        if paged == Some(true) && let Some(id) = record_id.as_deref() {
            return agents::history::page(&app,&project,&agent,&name,id,cursor.as_ref(),known.as_deref());
        }
        agents::session_history(&project,&agent,&name,limit,record_id.as_deref(),known.as_deref())
    }).await
}

#[tauri::command]
async fn agent_path_blocked(project: String, path: String, restricted: Option<bool>) -> Result<Option<String>, String> {
    blocking(move || {
        let check = |root: &Path, relative: &str| {
            if restricted == Some(true) && !agents::protection::readable_tree(root, &root.join(relative)) {
                return Some("Blocked an attachment with protected or unverifiable paths. Select individual project files.".into());
            }
            agent_ignore::block_reason(root, relative)
        };
        if all_projects::is_workspace_root(&project) {
            return Ok(match all_projects::project_for_workspace(&project, &path) {
                Some((root, relative)) => check(&root, &relative),
                None => Some("The path is outside the open projects.".into()),
            });
        }
        Ok(check(Path::new(&project), &path))
    })
    .await
}

#[tauri::command]
async fn save_agent_media(
    name: String,
    mime: String,
    data_base64: String,
) -> Result<agents::AgentAttachment, String> {
    blocking(move || agents::save_media(&name, &mime, &data_base64)).await
}

#[tauri::command]
async fn agent_prompt(
    window: tauri::Webview,
    app: tauri::AppHandle,
    mut request: agents::PromptRequest,
) -> Result<agents::TurnResult, String> {
    let stop = agents::prompt_stop::Guard::register(&request)?;
    let _turn = windows::Turn::new(window.label(), &request.turn_id);
    blocking(move || stop.run(|| {
        let (project, agent, name) = (request.project.clone(), request.agent.clone(), request.session.clone());
        request.resolve_checkout()?;
        let active = agents::backend::enter(&app, &request)?;
        let chat = agents::backend::Chat { project: &project, agent: &agent, session: &name };
        let backend = agents::backend::pick(&app, &chat)?;
        if !backend.owns(request.record_id.as_deref()) {
            // The empty chat this turn was meant for was replaced before the prompt started.
            request.record_id = Some(backend.start(&app, &chat, request.simple_turn())?.record_id);
        }
        active.report_tag_error(&request.turn_id, backend.runtime());
        let result = backend.send(&app, request)?;
        agents::history::completed(&app, project, agent, name, &result);
        Ok(result)
    })).await
}

#[tauri::command]
async fn agent_cancel(
    app: tauri::AppHandle,
    project: String,
    agent: String,
    session: String,
    turn_id: Option<String>,
    cooperative_only: Option<bool>,
) -> Result<(), String> {
    blocking(move || {
        let chat = agents::backend::Chat { project: &project, agent: &agent, session: &session };
        agents::backend::of(&chat).cancel(&app, &chat, turn_id.as_deref(), cooperative_only.unwrap_or_default())
    }).await
}

#[tauri::command]
fn agent_question_respond(window: tauri::Webview, request_id: String, answers: Vec<agent_questions::QuestionAnswer>, cancelled: bool, note: Option<String>) -> Result<(), String> {
    agent_questions::verify_owner(window.label(), &request_id)?;
    agent_questions::agent_question_respond(request_id, answers, cancelled, note)
}

#[tauri::command]
async fn agent_permission_respond(window: tauri::Webview, turn_id: Option<String>, request_id: String, allow: bool, decision: Option<String>) -> Result<(), String> {
    if let Some(id) = &turn_id { windows::verify_turn(window.label(), id)?; }
    // The daemon confirms each answer, so this must not hold the window's thread.
    blocking(move || agents::respond_permission(turn_id.as_deref(), &request_id, allow, decision)).await
}

#[tauri::command]
async fn agent_running_turns() -> Result<Vec<agents::remote::RunningTurn>, String> {
    blocking(|| Ok(agents::remote::running_turns())).await
}

#[tauri::command]
async fn agent_join(window: tauri::Webview, app: tauri::AppHandle, turn_id: String) -> Result<agents::TurnResult, String> {
    windows::verify_turn(window.label(), &turn_id)?;
    let id = turn_id.clone();
    let request = blocking(move || {
        agents::remote::take_over(&id);
        let end = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while windows::shows_turn(&id) && std::time::Instant::now() < end {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        agents::remote::request_of(&id).ok_or_else(|| "That turn has ended. Reopen the chat to see its reply.".into())
    }).await?;
    let stop = agents::prompt_stop::Guard::register(&request)?;
    let _turn = windows::Turn::new(window.label(), &turn_id);
    blocking(move || stop.run(|| {
        let result = agents::remote::join(&app, &turn_id)?;
        agents::history::completed(&app, request.project, request.agent, request.session, &result);
        Ok(result)
    })).await
}

#[tauri::command]
async fn list_directory(repo: String, path: String) -> Result<Vec<files::DirEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || files::list_directory(Path::new(&repo), &path))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn search_directory(repo: String, query: String) -> Result<files::DirSearch, String> {
    tauri::async_runtime::spawn_blocking(move || files::search_directory(Path::new(&repo), &query))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn open_change(repo: String, path: String, mode: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let full = fs_edit::project_file(Path::new(&repo), &path)?;
        if mode != "default" {
            return Err("Unsupported application".into());
        }
        files::open_with_default(&full)
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Keep the instance lock, plugin stores and webview data separate from release.
#[cfg(debug_assertions)]
fn separate_dev_instance(context: &mut tauri::Context<tauri::Wry>) {
    let config = context.config_mut();
    config.identifier.push_str(".dev");
    #[cfg(windows)]
    for window in &mut config.app.windows {
        window.data_directory = Some(std::path::PathBuf::from("webview-dev"));
        window.title = format!("{} (dev)", window.title);
    }
}

/// WebView2 draws its own find bar for Ctrl+F. Browser accelerator keys include
/// that bar, plus print, reload, and browser zoom. Turning them off leaves the
/// keystrokes for the page, where the note editor and panels find instead.
#[cfg(windows)]
fn disable_webview_find(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
    use windows_core::Interface;
    if let Err(error) = window.with_webview(|platform| {
        let controller = platform.controller();
        let disabled = (|| -> windows_core::Result<()> {
            let core = unsafe { controller.CoreWebView2() }?;
            let settings = unsafe { core.Settings() }?;
            let settings = settings.cast::<ICoreWebView2Settings3>()?;
            unsafe { settings.SetAreBrowserAcceleratorKeysEnabled(false) }?;
            Ok(())
        })();
        if let Err(error) = disabled {
            eprintln!("ce-wiki could not disable the webview find bar: {error}");
        }
    }) {
        eprintln!("ce-wiki could not reach the webview to disable find: {error}");
    }
}

pub fn run() {
    #[cfg_attr(not(debug_assertions), allow(unused_mut))]
    let mut context = tauri::generate_context!();
    #[cfg(debug_assertions)]
    separate_dev_instance(&mut context);
    #[cfg(debug_assertions)]
    if std::env::var("CE_WIKI_DEV_HIDDEN").as_deref() == Ok("1") {
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
            window.focus = false;
        }
    }

    cli::accept_current("main");
    let mut builder = tauri::Builder::default();
    // Registered first so a second launch exits before the other plugins start.
    // Its folder arguments are delivered to this window.
    builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        if let Some(window) = windows::target(app) {
            cli::accept(window.label(), &args, Path::new(&cwd), true);
            let _ = app.emit_to(window.label(), "cli-open", ());
            if app.config().app.windows.iter().any(|window| window.visible) {
                let _ = reveal_main(&window);
            }
        }
    }));
    // Suppress only Edge's built-in menu. Pages still receive contextmenu
    // events for their own actions, including in child webviews.
    #[cfg(windows)]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("webview-context-menu")
            .on_webview_ready(|webview| {
                if let Err(error) = webview.with_webview(|platform| {
                    let result = unsafe {
                        platform.controller().CoreWebView2()
                            .and_then(|core| core.Settings())
                            .and_then(|settings| settings.SetAreDefaultContextMenusEnabled(false))
                    };
                    if let Err(error) = result {
                        eprintln!("ce-wiki could not disable the WebView2 context menu: {error}");
                    }
                }) {
                    eprintln!("ce-wiki could not reach the webview to disable its context menu: {error}");
                }
            })
            .build(),
    );
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            let _ = app_settings::with_settings_lock(|| app_storage::migrate(app.handle(),"",""));
            settings_backup::start(app.handle().clone());
            #[cfg(debug_assertions)]
            if let Err(error) = dev_feedback::start(app.handle().clone()) {
                eprintln!("ce-wiki debug feedback unavailable: {error}");
            }
            agent_questions::install(app.handle());
            agents::install_emitter(app.handle().clone());
            let _ = app_settings::app_settings(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                windows::configure(&window)?;
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                let label = window.label().to_owned();
                cli::take(&label);
                let _ = window.emit("writer-changed", ());
                let last = windows::is_wiki(&label) && !window.app_handle().windows().keys()
                    .any(|other| other != &label && windows::is_wiki(other));
                tauri::async_runtime::spawn_blocking(move || watcher::release_window(&label));
                // Detached browser windows must not keep the runtime alive.
                if last {
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(debug_assertions)]
            dev_feedback::dev_feedback_push,
            app_settings,
            check_app_update,
            install_app_update,
            theme_css,
            patch_app_settings,
            workspace_state,
            save_workspace_state,
            standalone_document,
            take_cli_open,
            windows::new_window,
            list_agent_models,
            agent_advertised_models,
            probe_agent_models,
            vault_index_update,
            vault_search,
            vault_run_begin,
            vault_run_finish,
            vault_run_mark,
            vault_run_undo,
            vault_run_list,
            vault_run_text,
            reveal_in_explorer,
            reveal_change,
            open_change,
            list_directory,
            search_directory,
            read_text_file,
            write_text_file,
            read_binary_file,
            stat_path,
            folders_present,
            create_file,
            create_folder,
            rename_project_path,
            delete_project_path,
            import_paths,
            copy_file_paths,
            clipboard_file_paths,
            index_project,
            index_status,
            explorer_ignore_marks,
            mention_search,
            indexed_files,
            watch_project,
            unwatch_project,
            agent_sessions,
            agent_session_ensure,
            agent_session_summary,
            agent_session_history,
            agent_path_blocked,
            save_agent_media,
            agent_prompt,
            agent_permission_respond,
            agent_running_turns,
            agent_join,
            agent_question_respond,
            agent_cancel,
            browser::browser_open,
            browser::browser_reload,
            browser::browser_close,
            browser::browser_open_external,
            browser::browser_surface_layout,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                agent_cli::shutdown_catalog();
                agents::remote::shutdown(app_settings::keep_agents_running(_app));
                #[cfg(debug_assertions)]
                dev_feedback::clear_endpoint();
                agent_questions::shutdown();
                agents::stop_all();
            }
        });
}

