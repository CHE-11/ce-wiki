use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};

use std::time::{Duration, Instant};

use regex::Regex;

/// A cold CLI starts Node and can take longer than a few seconds to print its version.
const PROBE_TIMEOUT: Duration = Duration::from_secs(20);

/// Built-in agents and the CLI a person installs for each one.
const SPECS: &[Spec] = &[
    Spec {
        agent: "codex",
        programs: &["codex"],
    },
    Spec {
        agent: "claude",
        programs: &["claude"],
    },
    Spec {
        agent: "copilot",
        programs: &["copilot"],
    },
    Spec {
        agent: "opencode",
        programs: &["opencode"],
    },
    Spec {
        agent: "pi",
        programs: &["pi"],
    },
    Spec {
        agent: "antigravity",
        programs: &["agy"],
    },
    Spec {
        agent: "grok-build",
        programs: &["grok"],
    },
];

/// Install folders that are not always on PATH.
fn install_locations(agent: &str) -> Vec<PathBuf> {
    match agent {
        "antigravity" if cfg!(windows) => std::env::var_os("LOCALAPPDATA")
            .map(|base| vec![PathBuf::from(base).join("agy").join("bin").join("agy.exe")])
            .unwrap_or_default(),
        "opencode" => opencode_candidate_paths(
            std::env::var_os("LOCALAPPDATA")
                .map(PathBuf::from)
                .as_deref(),
            std::env::var_os("APPDATA").map(PathBuf::from).as_deref(),
            home_dir().as_deref(),
        ),
        "grok-build" => grok_candidate_paths(home_dir().as_deref()),
        "pi" => pi_candidate_paths(home_dir().as_deref()),
        _ => Vec::new(),
    }
}

/// Grok Build installs `grok` under `~/.grok/bin`. That folder is often missing
/// from a desktop app's PATH. The same folder also contains `agent.exe`, which
/// is Grok Build under a name other CLIs also use, so lookup stays on `grok`
/// and only falls back to that `agent.exe` after the version text says it is Grok.
fn grok_candidate_paths(home: Option<&Path>) -> Vec<PathBuf> {
    let Some(home) = home else {
        return Vec::new();
    };
    let mut paths = Vec::new();
    let bin = home.join(".grok").join("bin");
    for name in ["grok.exe", "grok.cmd", "grok.bat", "grok"] {
        paths.push(bin.join(name));
    }
    let local = home.join(".local").join("bin");
    for name in ["grok.exe", "grok.cmd", "grok"] {
        paths.push(local.join(name));
    }
    for name in ["agent.exe", "agent.cmd", "agent"] {
        paths.push(bin.join(name));
    }
    paths
}

/// Pi's own installer keeps its launchers under `~/.pi/agent/bin`.
fn pi_candidate_paths(home: Option<&Path>) -> Vec<PathBuf> {
    let names: &[&str] = if cfg!(windows) { &["pi.cmd", "pi.exe"] } else { &["pi"] };
    home.map(|home| home.join(".pi").join("agent").join("bin"))
        .map(|bin| names.iter().map(|name| bin.join(name)).collect())
        .unwrap_or_default()
}

/// Global shims for the OpenCode CLI. pnpm and npm put these next to their other globals,
/// and that directory is often missing from a desktop app's PATH.
fn opencode_candidate_paths(
    local_app_data: Option<&Path>,
    app_data: Option<&Path>,
    home: Option<&Path>,
) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Some(local) = local_app_data {
        let pnpm = local.join("pnpm");
        paths.push(pnpm.join("opencode.cmd"));
        paths.push(pnpm.join("opencode.exe"));
    }
    if let Some(app_data) = app_data {
        let npm = app_data.join("npm");
        paths.push(npm.join("opencode.cmd"));
        paths.push(npm.join("opencode.exe"));
    }
    if let Some(home) = home {
        paths.push(
            home.join(".local")
                .join("share")
                .join("pnpm")
                .join("opencode"),
        );
        paths.push(home.join("Library").join("pnpm").join("opencode"));
        paths.push(home.join(".local").join("bin").join("opencode"));
    }
    paths
}

/// `program` on PATH. Unlike `resolve_program`, this is None on every platform when the file is missing.
fn on_path(program: &str) -> Option<PathBuf> {
    if cfg!(windows) {
        return crate::editor::resolve_program(program)
            .ok()
            .filter(|path| path.is_file());
    }
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths)
        .map(|dir| dir.join(program))
        .find(|path| path.is_file())
}

/// The `agy` CLI, from PATH or its default install folder.
pub(crate) fn antigravity_program() -> Option<PathBuf> {
    on_path("agy").or_else(|| {
        install_locations("antigravity")
            .into_iter()
            .find(|path| path.is_file())
    })
}

/// The installed OpenCode CLI.
pub(crate) fn opencode_program() -> Option<PathBuf> {
    on_path("opencode")
        .or_else(|| {
            install_locations("opencode")
                .into_iter()
                .find(|path| path.is_file())
        })
        .or_else(|| usage_program("opencode"))
}

/// The installed GitHub Copilot CLI (`copilot --acp`).
pub(crate) fn copilot_program() -> Option<PathBuf> {
    on_path("copilot").or_else(|| usage_program("copilot"))
}

/// The installed Pi CLI.
pub(crate) fn pi_program() -> Option<PathBuf> {
    on_path("pi").or_else(|| install_locations("pi").into_iter().find(|path| path.is_file()))
}

const MODEL_LIST_TIMEOUT: Duration = Duration::from_secs(45);
static CODEX_PROGRAM: OnceLock<Option<PathBuf>> = OnceLock::new();

pub(crate) fn codex_program() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("CODEX_PATH") {
        return Some(PathBuf::from(path));
    }
    CODEX_PROGRAM
        .get_or_init(|| SPECS.iter().find(|spec| spec.agent == "codex").and_then(locate).map(|(path, _)| path))
        .clone()
}

type CodexModels = Vec<(String, String, bool, Option<Vec<String>>, Option<Vec<String>>)>;

pub(crate) fn codex_models() -> Result<CodexModels, String> {
    let program = codex_program().ok_or_else(|| "The Codex CLI is not installed.".to_string())?;
    type Startups = crate::agent_runtime::provider::Startups<PathBuf,CodexModels>;
    static STARTING: std::sync::OnceLock<Startups> = std::sync::OnceLock::new();
    STARTING.get_or_init(Startups::new).run(program.clone(), || load_codex_models(&program))
}

static CATALOG_CHILD: Mutex<Option<std::sync::Weak<Mutex<Child>>>> = Mutex::new(None);
static CATALOG_CLOSED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub(crate) struct OwnedCatalogChild(pub(crate) std::sync::Arc<Mutex<Child>>);

pub(crate) fn stop_catalog_child(child: &Mutex<Child>) {
    let mut child = child.lock().unwrap_or_else(|e| e.into_inner());
    if matches!(child.try_wait(), Ok(None)) {
        stop_tree(&mut child);
        let _ = child.wait();
    }
}

impl Drop for OwnedCatalogChild {
    fn drop(&mut self) {
        // Closing the client's stdin lets app-server exit normally first.
        for _ in 0..10 {
            if !matches!(self.0.lock().unwrap_or_else(|e|e.into_inner()).try_wait(),Ok(None)) {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        stop_catalog_child(&self.0);
    }
}

pub(crate) fn shutdown_catalog() {
    CATALOG_CLOSED.store(true, std::sync::atomic::Ordering::SeqCst);
    let child = CATALOG_CHILD.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some(active) = child.and_then(|c| c.upgrade()) {
        stop_catalog_child(&active);
    }
}

fn load_codex_models(program: &Path) -> Result<CodexModels, String> {
    let deadline = Instant::now() + MODEL_LIST_TIMEOUT;
    let mut command = cli_command(program, &["app-server"]);
    command
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    hide_window(&mut command);
    let mut registered = CATALOG_CHILD.lock().unwrap_or_else(|e| e.into_inner());
    if CATALOG_CLOSED.load(std::sync::atomic::Ordering::SeqCst) {
        return Err("Codex is shutting down.".into());
    }
    if registered.as_ref().and_then(std::sync::Weak::upgrade).is_some() {
        return Err("Provider is busy. Try again after the current request.".into());
    }
    let process = command.spawn().map_err(|error| format!("Could not start Codex app-server: {error}"))?;
    let child = OwnedCatalogChild(std::sync::Arc::new(Mutex::new(process)));
    *registered = Some(std::sync::Arc::downgrade(&child.0));
    drop(registered);
    let (stdin,stdout) = {
        let mut process = child.0.lock().unwrap_or_else(|e| e.into_inner());
        (process.stdin.take().ok_or("Codex app-server has no stdin.")?,
         process.stdout.take().ok_or("Codex app-server has no stdout.")?)
    };
    let client = crate::agent_runtime::Client::connect(stdin,stdout,deadline)?;
    list_models(client, deadline)
}

fn list_models(mut client: crate::agent_runtime::Client<impl std::io::Write>, deadline: Instant)
    -> Result<CodexModels, String> {
        let mut models = Vec::new();
        let mut cursor: Option<String> = None;
        for _ in 0..10 {
            let result = client.request("model/list", serde_json::json!({
                "cursor":cursor,"limit":100,"includeHidden":false
            }), deadline)?;
            models.extend(parse_codex_models(&result));
            cursor = result.get("nextCursor").and_then(serde_json::Value::as_str).map(str::to_string);
            if cursor.is_none() { break; }
        }
        if models.is_empty() { return Err("Codex did not report any visible models.".into()); }
        Ok(models)
}

fn parse_codex_models(result: &serde_json::Value) -> CodexModels {
    result.get("data").and_then(serde_json::Value::as_array).into_iter().flatten().filter_map(|model| {
        if model.get("hidden").and_then(serde_json::Value::as_bool) == Some(true) {
            return None;
        }
        let id = model.get("model").and_then(serde_json::Value::as_str)?.trim();
        if id.is_empty() {
            return None;
        }
        let name = model.get("displayName").and_then(serde_json::Value::as_str).unwrap_or(id).trim();
        let fast = model.get("serviceTiers").or_else(|| model.get("additionalSpeedTiers"))
            .and_then(|v| v.as_array()).is_some_and(|tiers| tiers.iter().any(|tier|
                matches!(tier.get("id").unwrap_or(tier).as_str(), Some("fast" | "priority"))));
        let efforts = model.get("supportedReasoningEfforts").and_then(serde_json::Value::as_array).map(|rows| {
            rows.iter().filter_map(|level| {
                level.get("reasoningEffort").and_then(serde_json::Value::as_str).or_else(|| level.as_str())
            }).map(str::to_string).collect()
        });
        Some((id.to_string(), if name.is_empty() { id } else { name }.to_string(), fast, efforts, crate::agent_models::input_modalities(model)))
    }).collect()
}

/// Models of the providers Pi is signed in to, as `provider/model`.
pub(crate) fn pi_models() -> Result<Vec<(String, String, bool, Option<bool>)>, String> {
    let program = pi_program().ok_or("The Pi CLI is not installed.")?;
    let output = run_cli_output(&program, PI_LIST_MODELS, MODEL_LIST_TIMEOUT).map_err(|error| match error {
        CliRunError::Spawn(error) => format!("Could not run the Pi CLI: {error}"),
        CliRunError::Timeout | CliRunError::Wait => "The Pi CLI did not list models in time.".into(),
    })?;
    let models = parse_pi_models(&output.text());
    if models.is_empty() {
        return Err("Pi has no models yet. Run pi in a terminal, then /login.".into());
    }
    Ok(models)
}

/// Without the first flag, listing models can run a project's own Pi extensions.
const PI_LIST_MODELS: &[&str] = &["--no-approve", "--list-models"];

/// Reads the table `pi --list-models` prints: provider, model, context, max-out, thinking, images.
fn parse_pi_models(text: &str) -> Vec<(String, String, bool, Option<bool>)> {
    let plain = strip_ansi(text);
    plain.lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>())
        .skip_while(|row| !row.starts_with(&["provider", "model"]))
        .skip(1)
        .filter(|row| row.len() == 6)
        .map(|row| {
            let id = format!("{}/{}", row[0], row[1]);
            let images = match row[5].to_ascii_lowercase().as_str() {
                "yes" => Some(true),
                "no" => Some(false),
                _ => None,
            };
            (id.clone(), id, row[4].eq_ignore_ascii_case("yes"), images)
        })
        .collect()
}

fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\u{1b}' {
            match chars.peek().copied() {
                Some('[') => {
                    chars.next();
                    for next in chars.by_ref() {
                        if next.is_ascii_alphabetic() {
                            break;
                        }
                    }
                    continue;
                }
                Some(']') => {
                    chars.next();
                    while let Some(next) = chars.next() {
                        if next == '\u{7}' {
                            break;
                        }
                        if next == '\u{1b}' && chars.peek() == Some(&'\\') {
                            chars.next();
                            break;
                        }
                    }
                    continue;
                }
                _ => {}
            }
        }
        if matches!(ch, '\u{200b}' | '\u{200c}' | '\u{200d}' | '\u{feff}') {
            continue;
        }
        out.push(ch);
    }
    out
}

/// The installed Grok Build CLI. The located file is Grok Build, not another
/// `agent` and not the `grok-build` command the Cursor IDE puts on PATH.
pub(crate) fn grok_program() -> Option<PathBuf> {
    let spec = SPECS.iter().find(|spec| spec.agent == "grok-build")?;
    locate(spec).map(|(path, _)| path)
}

struct Spec {
    agent: &'static str,
    programs: &'static [&'static str],
}

struct Found {
    agent: String,
    installed: String,
}

/// For `scripts/provider-gate.mjs`: the version of each agent's CLI, or null without one.
#[cfg(debug_assertions)]
pub(crate) const VERSIONS_FLAG: &str = "--ce-wiki-provider-versions";

#[cfg(debug_assertions)]
pub(crate) fn print_versions(agents: &[&str]) {
    let found = probe_all();
    let version = |agent: &str| found.iter().find(|item| item.agent == agent).map(|item| item.installed.clone());
    println!("{}", serde_json::Value::Object(agents.iter().map(|agent| ((*agent).to_owned(), serde_json::json!(version(agent)))).collect()));
}

fn probe_all() -> Vec<Found> {
    std::thread::scope(|scope| {
        let handles: Vec<_> = SPECS
            .iter()
            .map(|spec| scope.spawn(|| probe(spec)))
            .collect();
        handles
            .into_iter()
            .filter_map(|handle| handle.join().ok().flatten())
            .collect()
    })
}

fn probe(spec: &Spec) -> Option<Found> {
    let (_, installed) = locate(spec)?;
    Some(Found {
        agent: spec.agent.to_string(),
        installed,
    })
}

/// The first program for `spec` that prints a version, with that version.
/// Every match is tried, because an unrelated program can share a CLI's name.
fn locate(spec: &Spec) -> Option<(PathBuf, String)> {
    let mut seen = Vec::new();
    for program in spec.programs {
        for path in find_programs(program) {
            if seen.iter().any(|existing| existing == &path) {
                continue;
            }
            seen.push(path.clone());
            let Some((installed, text)) = read_version_detail(&path) else {
                continue;
            };
            if !version_fits(spec, &text) {
                continue;
            }
            return Some((path, installed));
        }
    }
    install_locations(spec.agent)
        .into_iter()
        .filter(|path| path.is_file())
        .find_map(|path| {
            if seen.iter().any(|existing| existing == &path) {
                return None;
            }
            let (installed, text) = read_version_detail(&path)?;
            if !version_fits(spec, &text) {
                return None;
            }
            Some((path, installed))
        })
}

/// Runnable files named `program` on PATH, on the stored user and machine PATH,
/// and in the folders package managers use for global commands.
fn find_programs(program: &str) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut push = |path: PathBuf| {
        if path.is_file() && runnable_program(&path) && !found.iter().any(|existing| existing == &path)
        {
            found.push(path);
        }
    };
    if let Ok(path) = crate::editor::resolve_program(program) {
        push(path);
    }
    for dir in search_dirs() {
        for candidate in candidate_names(&dir, program) {
            push(candidate);
        }
    }
    found
}

fn runnable_program(path: &Path) -> bool {
    if !cfg!(windows) {
        return true;
    }
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            matches!(
                extension.to_ascii_lowercase().as_str(),
                "exe" | "com" | "cmd" | "bat"
            )
        })
}

fn candidate_names(dir: &Path, program: &str) -> Vec<PathBuf> {
    if cfg!(windows) {
        ["exe", "cmd", "bat", "com"]
            .iter()
            .map(|extension| dir.join(format!("{program}.{extension}")))
            .collect()
    } else {
        vec![dir.join(program)]
    }
}

fn search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    #[cfg(windows)]
    dirs.extend(registry_path_dirs());
    dirs.extend(extra_cli_dirs());
    dirs
}

fn extra_cli_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(home) = home_dir() {
        dirs.push(home.join(".local").join("bin"));
        dirs.push(home.join(".cargo").join("bin"));
        dirs.push(home.join(".bun").join("bin"));
        dirs.push(home.join(".volta").join("bin"));
        dirs.push(home.join(".grok").join("bin"));
        dirs.push(home.join(".pi").join("agent").join("bin"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let local = PathBuf::from(local);
        dirs.push(local.join("pnpm").join("bin"));
        dirs.push(local.join("pnpm"));
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        dirs.push(PathBuf::from(appdata).join("npm"));
    }
    if let Some(pnpm_home) = std::env::var_os("PNPM_HOME") {
        let pnpm_home = PathBuf::from(pnpm_home);
        dirs.push(pnpm_home.join("bin"));
        dirs.push(pnpm_home);
    }
    if let Some(nvm) = std::env::var_os("NVM_SYMLINK") {
        dirs.push(PathBuf::from(nvm));
    }
    dirs
}

#[cfg(windows)]
fn registry_path_dirs() -> Vec<PathBuf> {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

    let sources = [
        (HKEY_CURRENT_USER, "Environment"),
        (
            HKEY_LOCAL_MACHINE,
            r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
        ),
    ];
    let mut dirs = Vec::new();
    for (hive, subkey) in sources {
        let Ok(key) = RegKey::predef(hive).open_subkey(subkey) else {
            continue;
        };
        let Ok(value) = key.get_value::<String, _>("Path") else {
            continue;
        };
        dirs.extend(std::env::split_paths(&expand_percent_env(&value)));
    }
    dirs
}

#[cfg(windows)]
fn expand_percent_env(value: &str) -> String {
    let mut expanded = String::new();
    let mut rest = value;
    while let Some(start) = rest.find('%') {
        expanded.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        if let Some(end) = after.find('%') {
            let name = &after[..end];
            if name.is_empty() {
                expanded.push('%');
            } else if let Some(replacement) = std::env::var_os(name) {
                expanded.push_str(&replacement.to_string_lossy());
            } else {
                expanded.push('%');
                expanded.push_str(name);
                expanded.push('%');
            }
            rest = &after[end + 1..];
        } else {
            expanded.push('%');
            expanded.push_str(after);
            break;
        }
    }
    expanded.push_str(rest);
    expanded
}

#[cfg(test)]
fn read_version(program: &Path) -> Option<String> {
    read_version_detail(program).map(|(installed, _)| installed)
}

fn read_version_detail(program: &Path) -> Option<(String, String)> {
    let output = run_cli(program, &["--version"], PROBE_TIMEOUT)?;
    if let Some(installed) = version_text(&output.stdout) {
        return Some((installed, output.stdout));
    }
    let installed = version_text(&output.stderr)?;
    Some((installed, output.stderr))
}

/// Grok Build prints a line that starts with `grok`, including when the file is
/// named `agent.exe`.
fn version_fits(spec: &Spec, text: &str) -> bool {
    spec.agent != "grok-build" || text.to_ascii_lowercase().contains("grok")
}

struct CliOutput {
    stdout: String,
    stderr: String,
}

impl CliOutput {
    fn text(&self) -> String {
        format!("{}\n{}", self.stdout, self.stderr)
    }
}

enum CliRunError {
    Spawn(std::io::Error),
    Timeout,
    Wait,
}

fn spawn_pipe_reader(pipe: Option<impl Read + Send + 'static>) -> std::thread::JoinHandle<String> {
    std::thread::spawn(move || {
        let Some(mut pipe) = pipe else {
            return String::new();
        };
        let mut buf = Vec::new();
        let _ = pipe.read_to_end(&mut buf);
        String::from_utf8_lossy(&buf).into_owned()
    })
}

/// Runs `program` with fixed `args` and no stdin, draining stdout and stderr concurrently
/// so outputs larger than the OS pipe buffer do not deadlock.
fn run_cli_output(
    program: &Path,
    args: &[&str],
    timeout: Duration,
) -> Result<CliOutput, CliRunError> {
    let mut command = cli_command(program, args);
    command
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("CI", "1")
        .env("NO_COLOR", "1");
    if let Some(dir) = program.parent() {
        let mut paths = vec![dir.to_path_buf()];
        if let Some(existing) = std::env::var_os("PATH") {
            paths.extend(std::env::split_paths(&existing));
        }
        if let Ok(joined) = std::env::join_paths(paths) {
            command.env("PATH", joined);
        }
    }
    hide_window(&mut command);
    let mut child = command.spawn().map_err(CliRunError::Spawn)?;
    let stdout_reader = spawn_pipe_reader(child.stdout.take());
    let stderr_reader = spawn_pipe_reader(child.stderr.take());
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < timeout => {
                std::thread::sleep(Duration::from_millis(40))
            }
            Ok(None) => {
                stop_tree(&mut child);
                let _ = child.wait();
                let _ = stdout_reader.join();
                let _ = stderr_reader.join();
                return Err(CliRunError::Timeout);
            }
            Err(_) => {
                stop_tree(&mut child);
                let _ = child.wait();
                let _ = stdout_reader.join();
                let _ = stderr_reader.join();
                return Err(CliRunError::Wait);
            }
        }
    };
    let stdout = stdout_reader.join().unwrap_or_default();
    let stderr = stderr_reader.join().unwrap_or_default();
    Ok(CliOutput {
        stdout,
        stderr,
    })
}

/// Runs `program` with fixed `args` and no stdin. Returns None when it cannot start or overruns `timeout`.
fn run_cli(program: &Path, args: &[&str], timeout: Duration) -> Option<CliOutput> {
    run_cli_output(program, args, timeout).ok()
}

/// `args` must be fixed words. `.cmd` and `.bat` shims run through cmd.exe.
pub(crate) fn cli_command(program: &Path, args: &[&str]) -> Command {
    let script = program
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("cmd") || ext.eq_ignore_ascii_case("bat"));
    if script {
        let mut command = Command::new("cmd.exe");
        // Pass the shim and its arguments separately. Joining them into one
        // quoted command line makes Rust escape the quotes, and cmd.exe then
        // looks for a program whose name includes those backslashes.
        command.arg("/d").arg("/c").arg(program).args(args);
        command
    } else {
        let mut command = Command::new(program);
        command.args(args);
        command
    }
}

pub(crate) fn hide_window(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    let _ = command;
}

pub(crate) fn stop_tree(child: &mut Child) {
    #[cfg(windows)]
    {
        let mut command = Command::new("taskkill");
        command
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        hide_window(&mut command);
        let _ = command.status();
    }
    let _ = child.kill();
}

pub(crate) fn usage_program(name: &str) -> Option<PathBuf> {
    // Background polling must never resolve commands from the working directory
    // or a project-local package manager shim.
    let programs: &[&str] = match name {
        "tokscale" => &["tokscale"],
        _ => SPECS.iter().find(|spec| spec.agent == name)?.programs,
    };
    let mut dirs = extra_cli_dirs();
    dirs.extend(search_dirs());
    for dir in dirs {
        if !dir.is_absolute() || dir.components().any(|part| {
            part.as_os_str().eq_ignore_ascii_case("node_modules")
                || part.as_os_str().eq_ignore_ascii_case(".venv")
        }) {
            continue;
        }
        for name in programs {
            for candidate in candidate_names(&dir, name) {
                if candidate.is_file() && runnable_program(&candidate) {
                    return Some(candidate);
                }
            }
        }
    }
    // The Antigravity installer's folder is not always on a desktop app's PATH.
    if name == "antigravity" {
        return install_locations(name).into_iter().find(|path| path.is_file());
    }
    None
}

pub(crate) fn home_dir() -> Option<PathBuf> {
    let primary = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(primary)
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
}

fn version_pattern() -> &'static Regex {
    static PATTERN: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    PATTERN.get_or_init(|| {
        Regex::new(r"(\d+(?:\.\d+){1,3})(?:-([0-9A-Za-z][0-9A-Za-z.-]*))?")
            .expect("version pattern")
    })
}

/// The first version token in `text`, including a prerelease or build suffix.
fn version_text(text: &str) -> Option<String> {
    let caps = version_pattern().captures(text)?;
    let numbers = caps.get(1)?.as_str();
    Some(match caps.get(2) {
        Some(suffix) => format!("{numbers}-{}", suffix.as_str()),
        None => numbers.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::{
        candidate_names, grok_candidate_paths,
        opencode_candidate_paths, version_text,
    };
    use std::path::Path;

    #[test]
    fn codex_app_server_models_follow_pagination() {
        let frames = concat!(
            "{\"id\":1,\"result\":{}}\n",
            "{\"id\":2,\"result\":{\"data\":[{\"model\":\"a\"}],\"nextCursor\":\"more\"}}\n",
            "{\"id\":3,\"result\":{\"data\":[{\"model\":\"b\"}]}}\n"
        );
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
        let client = crate::agent_runtime::Client::connect(
            Vec::new(), std::io::Cursor::new(frames.as_bytes()), deadline
        ).unwrap();
        let models = super::list_models(client, deadline).unwrap();
        assert_eq!(models.iter().map(|m| m.0.as_str()).collect::<Vec<_>>(), ["a", "b"]);
    }

    #[test]
    fn codex_app_server_models_keep_picker_order_and_visibility() {
        let result = serde_json::json!({
            "data": [
                {"model": "gpt-6.3-astra", "displayName": "GPT-6.3-Astra", "hidden": false, "inputModalities": ["text"], "serviceTiers": [{"id":"priority"}], "supportedReasoningEfforts": [{"reasoningEffort": "low"}, {"reasoningEffort": "high"}]},
                {"model": "gpt-6.2-sol", "displayName": "GPT-6.2-Sol", "hidden": false},
                {"model": "gpt-6.1-terra", "displayName": "GPT-6.1-Terra", "hidden": true}
            ]
        });
        assert_eq!(
            super::parse_codex_models(&result),
            vec![
                ("gpt-6.3-astra".into(), "GPT-6.3-Astra".into(), true, Some(vec!["low".into(), "high".into()]), Some(vec!["text".into()])),
                ("gpt-6.2-sol".into(), "GPT-6.2-Sol".into(), false, None, None),
            ]
        );
    }

    #[test]
    fn version_text_keeps_the_first_token() {
        assert_eq!(
            version_text("codex-cli 0.175.0").as_deref(),
            Some("0.175.0")
        );
        assert_eq!(
            version_text("2.1.337 (Claude Code)").as_deref(),
            Some("2.1.337")
        );
        assert_eq!(
            version_text("2026.12.04-3564be9").as_deref(),
            Some("2026.12.04-3564be9")
        );
        assert_eq!(version_text("no version here"), None);
    }

    #[test]
    fn large_cli_output_does_not_deadlock() {
        let dir = std::env::temp_dir().join(format!(
            "ce-wiki-large-models-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let data = dir.join("models.txt");
        let mut body = String::from("Available models\n\n");
        let count = 1200;
        for index in 0..count {
            body.push_str(&format!(
                "model-{index:04} - Test Model {index:04} With A Long Description To Exceed Pipe Buffer\n"
            ));
        }
        assert!(body.len() > 64 * 1024);
        std::fs::write(&data, &body).unwrap();

        let script = if cfg!(windows) {
            let path = dir.join("agent.cmd");
            std::fs::write(
                &path,
                format!("@echo off\r\ntype \"{}\"\r\n", data.display()),
            )
            .unwrap();
            path
        } else {
            let path = dir.join("agent");
            std::fs::write(&path, format!("#!/bin/sh\ncat \"{}\"\n", data.display())).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let mut perms = std::fs::metadata(&path).unwrap().permissions();
                perms.set_mode(0o755);
                std::fs::set_permissions(&path, perms).unwrap();
            }
            path
        };

        let output = super::run_cli(&script, &[], super::PROBE_TIMEOUT).unwrap();
        let _ = std::fs::remove_dir_all(&dir);
        let models: Vec<&str> = output.stdout.lines().filter(|line| line.starts_with("model-")).collect();
        assert_eq!(models.len(), count);
        assert!(models[0].starts_with("model-0000 "));
        assert!(models[count - 1].starts_with("model-1199 "));
    }


    #[test]
    fn pi_model_table_becomes_ids() {
        let table = "Warning: one two three four five\nprovider   model            context  max-out  thinking  images\n\
            anthropic  claude-opus-5-6  200K     64K      yes       yes   \n\
            anthropic  claude-haiku-5-5 200K     64K      yes       yes   \n\
            router     openai/gpt-x     128K     16.4K    no        no    \n";
        let ids: Vec<String> = super::parse_pi_models(table).into_iter().map(|(id, _, _, _)| id).collect();
        assert_eq!(super::parse_pi_models(table).into_iter().map(|(_, _, thinking, _)| thinking).collect::<Vec<_>>(), [true, true, false]);
        assert_eq!(super::parse_pi_models(table).into_iter().map(|row| row.3).collect::<Vec<_>>(), [Some(true), Some(true), Some(false)]);
        assert_eq!(ids, ["anthropic/claude-opus-5-6", "anthropic/claude-haiku-5-5", "router/openai/gpt-x"]);
    }

    #[test]
    fn grok_build_looks_up_the_grok_cli() {
        let spec = super::SPECS
            .iter()
            .find(|spec| spec.agent == "grok-build")
            .unwrap();
        assert_eq!(spec.programs, &["grok"]);
        assert!(!spec.programs.contains(&"agent"));
        assert!(!spec.programs.contains(&"grok-build"));
    }

    #[test]
    fn grok_candidates_include_the_home_install_and_local_bin() {
        let paths = grok_candidate_paths(Some(Path::new("C:/Users/me")));
        let text: Vec<String> = paths
            .iter()
            .map(|path| path.to_string_lossy().replace('\\', "/"))
            .collect();
        assert!(text.iter().any(|path| path.ends_with(".grok/bin/grok.exe")));
        assert!(text.iter().any(|path| path.ends_with(".grok/bin/grok")));
        assert!(text.iter().any(|path| path.ends_with(".local/bin/grok")));
        assert!(text.iter().any(|path| path.ends_with(".grok/bin/agent.exe")));
    }

    #[test]
    fn later_agent_shims_are_listed_beside_an_earlier_agent_exe() {
        let root = std::env::temp_dir().join(format!(
            "ce-wiki-agent-lookup-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let first = root.join("other");
        let second = root.join("agent");
        std::fs::create_dir_all(&first).unwrap();
        std::fs::create_dir_all(&second).unwrap();
        if cfg!(windows) {
            std::fs::write(first.join("agent.exe"), "").unwrap();
            std::fs::write(second.join("agent.cmd"), "@echo off\r\n").unwrap();
        } else {
            std::fs::write(first.join("agent"), "").unwrap();
            std::fs::write(second.join("agent"), "").unwrap();
        }
        let mut found = Vec::new();
        for dir in [&first, &second] {
            for candidate in candidate_names(dir, "agent") {
                if candidate.is_file() {
                    found.push(candidate);
                }
            }
        }
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(found.len(), 2);
    }

    #[test]
    fn opencode_candidates_include_the_pnpm_and_npm_shims() {
        let paths = opencode_candidate_paths(
            Some(Path::new("C:/Users/me/AppData/Local")),
            Some(Path::new("C:/Users/me/AppData/Roaming")),
            Some(Path::new("C:/Users/me")),
        );
        let text: Vec<String> = paths
            .iter()
            .map(|path| path.to_string_lossy().replace('\\', "/"))
            .collect();
        assert!(text.iter().any(|path| path.ends_with("pnpm/opencode.cmd")));
        assert!(text.iter().any(|path| path.ends_with("npm/opencode.cmd")));
        assert!(
            text.iter()
                .any(|path| path.ends_with(".local/share/pnpm/opencode"))
        );
        assert!(
            text.iter()
                .any(|path| path.ends_with("Library/pnpm/opencode"))
        );
    }

    #[cfg(windows)]
    #[test]
    fn slow_cmd_shim_version_is_still_read() {
        let dir = std::env::temp_dir().join(format!(
            "ce-wiki-slow-cli-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let shim = dir.join("agent.cmd");
        std::fs::write(
            &shim,
            "@echo off\r\nping -n 7 127.0.0.1 >nul\r\necho 2026.12.10-bbb5732\r\n",
        )
        .unwrap();
        let version = super::read_version(&shim);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(version.as_deref(), Some("2026.12.10-bbb5732"));
    }

    #[cfg(windows)]
    #[test]
    fn grok_build_cli_is_detected_when_installed() {
        let Some(home) = super::home_dir() else {
            return;
        };
        let grok = home.join(".grok").join("bin").join("grok.exe");
        if !grok.is_file() {
            return;
        }
        let spec = super::SPECS
            .iter()
            .find(|spec| spec.agent == "grok-build")
            .unwrap();
        let Some((path, version)) = super::locate(spec) else {
            panic!("Grok Build is installed at {} but agent settings did not find it", grok.display());
        };
        assert!(
            !version.starts_with("20") || path.to_string_lossy().to_ascii_lowercase().contains("grok"),
            "found {} at {}, which does not look like Grok Build",
            version,
            path.display()
        );
    }

    #[cfg(windows)]
    #[test]
    fn installed_codex_shim_is_detected_when_present() {
        let Some(local) = std::env::var_os("LOCALAPPDATA") else {
            return;
        };
        let shim = std::path::PathBuf::from(local)
            .join("pnpm")
            .join("bin")
            .join("codex.CMD");
        if !shim.is_file() {
            return;
        }
        let spec = super::SPECS
            .iter()
            .find(|spec| spec.agent == "codex")
            .unwrap();
        let found = super::locate(spec);
        assert!(
            found.is_some(),
            "codex is installed at {} but agent settings did not find it",
            shim.display()
        );
    }

    #[cfg(windows)]
    #[test]
    fn cmd_shim_version_is_read_from_a_path_with_spaces() {
        let dir = std::env::temp_dir().join(format!(
            "ce ade cli {}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let shim = dir.join("codex.CMD");
        std::fs::write(&shim, "@echo off\r\necho codex-cli 0.177.3\r\n").unwrap();
        let version = super::read_version(&shim);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(version.as_deref(), Some("0.177.3"));
    }
}
