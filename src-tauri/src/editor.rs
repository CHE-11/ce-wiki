//! Resolve provider executables without starting a shell.
use std::path::{Path, PathBuf};

pub(crate) fn resolve_program(program: &str) -> Result<PathBuf, String> {
    let path = Path::new(program);
    if path.is_absolute() || path.components().count() > 1 {
        return if path.is_file() {
            Ok(path.to_path_buf())
        } else {
            Err(format!("{program} was not found."))
        };
    }
    #[cfg(windows)]
    {
        windows::where_program(program).ok_or_else(|| format!("{program} was not found on PATH."))
    }
    #[cfg(not(windows))]
    {
        Ok(PathBuf::from(program))
    }
}

#[cfg(windows)]
mod windows {
    use std::{path::PathBuf, process::{Command, Stdio}};

    /// `where` also lists extensionless shell scripts, which Windows cannot run.
    pub(super) fn where_program(name: &str) -> Option<PathBuf> {
        let output = hidden_command("where.exe").arg(name).output().ok()?;
        if !output.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        text.lines()
            .map(|line| PathBuf::from(line.trim()))
            .find(|path| {
                let runnable = path
                    .extension()
                    .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
                    .is_some_and(|extension| {
                        matches!(extension.as_str(), "exe" | "com" | "cmd" | "bat")
                    });
                runnable && path.is_file()
            })
    }

    fn hidden_command(program: &str) -> Command {
        use std::os::windows::process::CommandExt;
        let mut command = Command::new(program);
        command
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000);
        command
    }
}
