use std::path::Path;
use std::process::{Command, Stdio};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub(crate) fn prepare(dir: &Path, args: &[&str], interactive: bool) -> Command {
    let mut command = Command::new("git");
    // A timestamp-only change can make diff refresh the index even when
    // optional locks are disabled. Keep the override local to this invocation.
    if args.first() == Some(&"diff") {
        command.args(["-c", "diff.autoRefreshIndex=false"]);
    }
    // Skip optional status refreshes. Git still takes required locks for writes.
    command
        .env("GIT_OPTIONAL_LOCKS", "0")
        .args(args)
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    // Interactive sign-in has to be able to open the Git Credential Manager window.
    if !interactive {
        command.env("GIT_TERMINAL_PROMPT", "0");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(CREATE_NO_WINDOW);
        }
    }

    command
}

fn map_start_error(error: std::io::Error, dir: &Path) -> String {
    if error.kind() == std::io::ErrorKind::NotFound && dir.is_dir() {
        "git was not found on PATH".to_string()
    } else {
        format!("Failed to start git: {error}")
    }
}

pub(crate) fn git_stdout(dir: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let output = prepare(dir, args, false)
        .output()
        .map_err(|error| map_start_error(error, dir))?;
    if output.status.success() {
        return Ok(output.stdout);
    }

    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let detail = if !stderr.is_empty() {
        stderr
    } else if !stdout.is_empty() {
        stdout
    } else {
        format!("exit {}", output.status)
    };
    let command_name = args.first().copied().unwrap_or("git");
    Err(format!("git {command_name} failed: {detail}"))
}

pub fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let stdout = git_stdout(dir, args)?;
    Ok(String::from_utf8_lossy(&stdout).into_owned())
}

