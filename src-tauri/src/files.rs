use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::Serialize;

const SEARCH_MATCH_LIMIT: usize = 300;
const SEARCH_VISIT_LIMIT: usize = 50_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DirKind {
    File,
    Folder,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub relative_path: String,
    pub kind: DirKind,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirSearch {
    pub entries: Vec<DirEntry>,
    pub truncated: bool,
}

/// True when each path is a directory on this computer. A synced project can be missing here.
pub fn folders_present(paths: &[String]) -> Vec<bool> {
    paths.iter().map(|path| Path::new(path).is_dir()).collect()
}

pub fn list_directory(repo: &Path, relative: &str) -> Result<Vec<DirEntry>, String> {
    let relative = normalize_relative(relative)?;
    let dir = directory_in_repo(repo, &relative)?;
    let read = fs::read_dir(&dir)
        .map_err(|error| format!("Could not read {}: {error}", display_path(&dir).display()))?;
    let mut entries = Vec::new();
    for item in read {
        let Ok(item) = item else {
            continue;
        };
        let name = item.file_name().to_string_lossy().into_owned();
        if name.is_empty() || name == "." || name == ".." {
            continue;
        }
        let relative_path = if relative.is_empty() {
            name.clone()
        } else {
            format!("{relative}/{name}")
        };
        entries.push(DirEntry {
            name,
            relative_path,
            kind: entry_kind(&item.path()),
        });
    }
    sort_entries(&mut entries);
    Ok(entries)
}

pub fn search_directory(repo: &Path, query: &str) -> Result<DirSearch, String> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() {
        return Err("Enter a name to search for.".into());
    }
    if !repo.is_dir() {
        return Err(format!("Folder does not exist: {}", repo.display()));
    }
    let root = repo
        .canonicalize()
        .map_err(|error| format!("Could not open {}: {error}", repo.display()))?;
    let mut entries = Vec::new();
    let mut seen = HashSet::new();
    seen.insert(root.clone());
    let mut stack = vec![(root.clone(), String::new())];
    let mut visited = 0usize;

    while let Some((dir, relative)) = stack.pop() {
        let Ok(read) = fs::read_dir(&dir) else {
            continue;
        };
        for item in read {
            let Ok(item) = item else {
                continue;
            };
            visited += 1;
            if visited > SEARCH_VISIT_LIMIT {
                return Ok(finish_search(entries, true));
            }
            let name = item.file_name().to_string_lossy().into_owned();
            if name.is_empty() || name.eq_ignore_ascii_case(".git") {
                continue;
            }
            let path = item.path();
            let relative_path = if relative.is_empty() {
                name.clone()
            } else {
                format!("{relative}/{name}")
            };
            let kind = entry_kind(&path);
            if name.to_lowercase().contains(&needle) {
                if entries.len() >= SEARCH_MATCH_LIMIT {
                    return Ok(finish_search(entries, true));
                }
                entries.push(DirEntry {
                    name: name.clone(),
                    relative_path: relative_path.clone(),
                    kind,
                });
            }
            if kind == DirKind::Folder && descend_into(&path, &root, &mut seen) {
                stack.push((path, relative_path));
            }
        }
    }

    Ok(finish_search(entries, false))
}

#[cfg(test)]
fn child_directory(root: &Path, target: &Path) -> Result<PathBuf, String> {
    if !root.is_dir() {
        return Err(format!(
            "Workspace folder does not exist: {}",
            root.display()
        ));
    }
    if !target.exists() {
        return Err(format!("Path does not exist: {}", target.display()));
    }

    let root = root
        .canonicalize()
        .map_err(|error| format!("Could not open {}: {error}", root.display()))?;
    let target = target
        .canonicalize()
        .map_err(|error| format!("Could not open {}: {error}", target.display()))?;

    if is_same_path(&root, &target) {
        return Err("The workspace folder cannot be deleted.".into());
    }
    if !is_strict_child(&root, &target) {
        return Err("That path is outside the workspace.".into());
    }

    Ok(target)
}

pub(crate) fn display_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = text.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    path.to_path_buf()
}

fn component_eq(left: Component<'_>, right: Component<'_>) -> bool {
    left.as_os_str().eq_ignore_ascii_case(right.as_os_str())
}

pub(crate) fn is_same_path(left: &Path, right: &Path) -> bool {
    let mut left_iter = left.components();
    let mut right_iter = right.components();
    loop {
        match (left_iter.next(), right_iter.next()) {
            (None, None) => return true,
            (Some(left_component), Some(right_component))
                if component_eq(left_component, right_component) => {}
            _ => return false,
        }
    }
}

pub fn open_folder(path: &Path) -> Result<(), String> {
    if !path.is_dir() {
        return Err(format!("Cannot find project folder: {}", path.display()));
    }
    let directory = display_path(path);
    #[cfg(windows)]
    {
        reveal_existing(&directory)
    }
    #[cfg(not(windows))]
    {
        start_default(&directory)
    }
}

pub fn reveal_path(path: &Path) -> Result<(), String> {
    let target = if path.exists() {
        display_path(path)
    } else {
        let parent = path
            .parent()
            .filter(|parent| parent.exists())
            .ok_or_else(|| format!("Path does not exist: {}", path.display()))?;
        display_path(parent)
    };
    reveal_existing(&target)
}

/// Opens an address the caller has already restricted to a public http(s) page.
pub(crate) fn open_validated_page(url: &str) -> Result<(), String> {
    start_default(Path::new(url))
}

pub fn open_with_default(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Err(format!("File does not exist: {}", path.display()));
    }
    start_default(&display_path(path))
}

fn reveal_existing(path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let directory = if path.is_dir() {
            path
        } else {
            path.parent()
                .filter(|parent| parent.is_dir())
                .ok_or_else(|| format!("Cannot find the folder containing {}", path.display()))?
        };
        // A null verb respects file managers registered with a custom default folder verb.
        return windows_shell::execute(directory, None);
    }
    #[cfg(target_os = "macos")]
    {
        return spawn_command("open", &["-R", &path.to_string_lossy()]);
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let directory = if path.is_dir() {
            path.to_path_buf()
        } else {
            path.parent().unwrap_or(path).to_path_buf()
        };
        return spawn_command("xdg-open", &[&directory.to_string_lossy()]);
    }
}

fn start_default(path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        return windows_shell::execute(path, Some("open"));
    }
    #[cfg(target_os = "macos")]
    {
        return spawn_command("open", &[&path.to_string_lossy()]);
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        return spawn_command("xdg-open", &[&path.to_string_lossy()]);
    }
}

pub(crate) fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    let mut chunks = data.chunks_exact(3);
    for chunk in chunks.by_ref() {
        let value = ((chunk[0] as u32) << 16) | ((chunk[1] as u32) << 8) | chunk[2] as u32;
        out.push(TABLE[((value >> 18) & 63) as usize] as char);
        out.push(TABLE[((value >> 12) & 63) as usize] as char);
        out.push(TABLE[((value >> 6) & 63) as usize] as char);
        out.push(TABLE[(value & 63) as usize] as char);
    }
    let rest = chunks.remainder();
    if rest.len() == 1 {
        let value = (rest[0] as u32) << 16;
        out.push(TABLE[((value >> 18) & 63) as usize] as char);
        out.push(TABLE[((value >> 12) & 63) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rest.len() == 2 {
        let value = ((rest[0] as u32) << 16) | ((rest[1] as u32) << 8);
        out.push(TABLE[((value >> 18) & 63) as usize] as char);
        out.push(TABLE[((value >> 12) & 63) as usize] as char);
        out.push(TABLE[((value >> 6) & 63) as usize] as char);
        out.push('=');
    }
    out
}

#[cfg(unix)]
fn spawn_command(program: &str, args: &[&str]) -> Result<(), String> {
    std::process::Command::new(program)
        .args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|error| {
            format!(
                "Could not open {}: {error}",
                args.last().unwrap_or(&program)
            )
        })?;
    Ok(())
}

#[cfg(windows)]
mod windows_shell {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show_cmd: i32,
        ) -> isize;
    }

    pub fn execute(path: &Path, verb: Option<&str>) -> Result<(), String> {
        let file = wide(path.as_os_str());
        let operation = verb.map(|name| wide(std::ffi::OsStr::new(name)));
        let code = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                operation.as_ref().map_or(std::ptr::null(), |name| name.as_ptr()),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1,
            )
        };
        if code > 32 {
            return Ok(());
        }
        Err(format!("Could not open {} (error {code}).", path.display()))
    }

    fn wide(value: &std::ffi::OsStr) -> Vec<u16> {
        value.encode_wide().chain(std::iter::once(0)).collect()
    }
}

pub(crate) fn is_strict_child(root: &Path, target: &Path) -> bool {
    let mut root_iter = root.components();
    let mut target_iter = target.components();
    loop {
        match root_iter.next() {
            Some(root_component) => match target_iter.next() {
                Some(target_component) if component_eq(root_component, target_component) => {}
                _ => return false,
            },
            None => return target_iter.next().is_some(),
        }
    }
}

/// Git path checks reject the repository root and `.git`. The explorer still
/// opens both, so this repeats that canonical-prefix guard without those refusals.
fn directory_in_repo(repo: &Path, relative: &str) -> Result<PathBuf, String> {
    if !repo.is_dir() {
        return Err(format!("Folder does not exist: {}", repo.display()));
    }
    let root = repo
        .canonicalize()
        .map_err(|error| format!("Could not open {}: {error}", repo.display()))?;
    let relative = normalize_relative(relative)?;
    let full = if relative.is_empty() {
        root.clone()
    } else {
        root.join(relative)
    };
    let canonical = full
        .canonicalize()
        .map_err(|_| format!("Folder does not exist: {}", display_path(&full).display()))?;
    if !is_same_path(&root, &canonical) && !is_strict_child(&root, &canonical) {
        return Err("That path is outside the repository.".into());
    }
    if !canonical.is_dir() {
        return Err(format!(
            "Folder does not exist: {}",
            display_path(&canonical).display()
        ));
    }
    Ok(canonical)
}

pub(crate) fn normalize_relative(value: &str) -> Result<String, String> {
    let relative = value.trim().replace('\\', "/");
    if relative.is_empty() {
        return Ok(String::new());
    }
    if relative.starts_with('/')
        || relative.starts_with('~')
        || relative.chars().any(|ch| ch == '\0' || ch == ':')
    {
        return Err("That path is outside the repository.".into());
    }
    if relative
        .split('/')
        .any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err("That path is outside the repository.".into());
    }
    Ok(relative)
}

fn entry_kind(path: &Path) -> DirKind {
    match path.metadata() {
        Ok(meta) if meta.is_dir() => DirKind::Folder,
        _ => DirKind::File,
    }
}

fn sort_entries(entries: &mut [DirEntry]) {
    entries.sort_by(|left, right| {
        kind_rank(left.kind)
            .cmp(&kind_rank(right.kind))
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
            .then_with(|| left.name.cmp(&right.name))
    });
}

fn kind_rank(kind: DirKind) -> u8 {
    match kind {
        DirKind::Folder => 0,
        DirKind::File => 1,
    }
}

fn finish_search(mut entries: Vec<DirEntry>, truncated: bool) -> DirSearch {
    sort_entries(&mut entries);
    DirSearch { entries, truncated }
}

fn descend_into(path: &Path, root: &Path, seen: &mut HashSet<PathBuf>) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    let file_type = meta.file_type();
    if !file_type.is_dir() && !file_type.is_symlink() {
        return false;
    }
    let Ok(canonical) = path.canonicalize() else {
        return false;
    };
    if !canonical.is_dir() {
        return false;
    }
    if !is_same_path(root, &canonical) && !is_strict_child(root, &canonical) {
        return false;
    }
    seen.insert(canonical)
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::{
        DirKind, child_directory,
        display_path, folders_present,
        is_strict_child, list_directory, search_directory,
    };

    fn scratch(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ce-wiki-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn folders_present_marks_a_missing_path() {
        let root = scratch("present");
        let missing = root.join("gone");
        let flags = folders_present(&[root.display().to_string(), missing.display().to_string()]);
        assert_eq!(flags, vec![true, false]);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn strips_verbatim_prefix() {
        assert_eq!(
            display_path(Path::new(r"\\?\C:\repos\demo")),
            PathBuf::from(r"C:\repos\demo")
        );
        assert_eq!(
            display_path(Path::new(r"\\?\UNC\server\share")),
            PathBuf::from(r"\\server\share")
        );
    }

    #[test]
    fn child_directory_accepts_descendants_only() {
        let root = scratch("delete-root");
        let child = root.join("group").join("repo");
        fs::create_dir_all(&child).unwrap();
        let sibling = scratch("delete-sibling");

        let file = child.join("note.txt");
        fs::write(&file, "x").unwrap();

        assert!(child_directory(&root, &child).is_ok());
        assert!(child_directory(&root, &file).is_ok());
        assert!(child_directory(&root, &root).is_err());
        assert!(child_directory(&root, &sibling).is_err());
        assert!(child_directory(&root, &sibling.join("note.txt")).is_err());

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&sibling);
    }

    #[cfg(windows)]
    #[test]
    fn strict_child_ignores_case_and_rejects_siblings() {
        let root = Path::new(r"C:\Work\Repos");
        assert!(is_strict_child(root, Path::new(r"c:\work\repos\app")));
        assert!(!is_strict_child(root, root));
        assert!(!is_strict_child(
            root,
            Path::new(r"C:\Work\Repos-other\app")
        ));
        assert!(!is_strict_child(root, Path::new(r"C:\Work")));
    }

    #[test]
    fn list_directory_sorts_folders_and_stays_inside() {
        let root = scratch("list");
        fs::create_dir_all(root.join("src").join("lib")).unwrap();
        fs::write(root.join("readme.txt"), "hi").unwrap();
        fs::write(root.join("src").join("main.ts"), "x").unwrap();
        fs::create_dir_all(root.join(".git").join("objects")).unwrap();
        fs::write(root.join(".git").join("config"), "").unwrap();
        fs::write(
            root.join(".git").join("objects").join("secret-name.txt"),
            "",
        )
        .unwrap();

        let entries = list_directory(&root, "").unwrap();
        let src = entries.iter().find(|entry| entry.name == "src").unwrap();
        let readme = entries
            .iter()
            .find(|entry| entry.name == "readme.txt")
            .unwrap();
        assert_eq!(src.kind, DirKind::Folder);
        assert_eq!(readme.kind, DirKind::File);
        assert!(
            entries
                .iter()
                .position(|entry| entry.name == "src")
                .unwrap()
                < entries
                    .iter()
                    .position(|entry| entry.name == "readme.txt")
                    .unwrap()
        );

        let nested = list_directory(&root, "src").unwrap();
        assert!(
            nested.iter().any(|entry| {
                entry.relative_path == "src/main.ts" && entry.kind == DirKind::File
            })
        );
        assert!(
            nested
                .iter()
                .any(|entry| { entry.name == "lib" && entry.kind == DirKind::Folder })
        );
        assert!(list_directory(&root, "..").is_err());
        assert!(list_directory(&root, "src/../../secret").is_err());
        assert!(list_directory(&root, ".git").is_ok());

        let found = search_directory(&root, "main").unwrap();
        assert!(
            found
                .entries
                .iter()
                .any(|entry| entry.relative_path == "src/main.ts")
        );
        let hidden = search_directory(&root, "secret-name").unwrap();
        assert!(hidden.entries.is_empty());
        assert!(search_directory(&root, "   ").is_err());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn search_does_not_follow_a_link_outside_the_repo() {
        let root = scratch("link");
        let outside = scratch("link-out");
        fs::write(outside.join("secret.txt"), "nope").unwrap();
        fs::create_dir_all(root.join("nested")).unwrap();
        let link = root.join("nested").join("escape");
        if link_dir(&outside, &link).is_err() {
            let _ = fs::remove_dir_all(&root);
            let _ = fs::remove_dir_all(&outside);
            return;
        }

        let listed = list_directory(&root, "nested").unwrap();
        assert!(
            listed
                .iter()
                .any(|entry| entry.name == "escape" && entry.kind == DirKind::Folder)
        );
        assert!(list_directory(&root, "nested/escape").is_err());
        let found = search_directory(&root, "secret").unwrap();
        assert!(found.entries.is_empty());

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    #[cfg(windows)]
    fn link_dir(target: &Path, link: &Path) -> std::io::Result<()> {
        std::os::windows::fs::symlink_dir(target, link)
    }

    #[cfg(unix)]
    fn link_dir(target: &Path, link: &Path) -> std::io::Result<()> {
        std::os::unix::fs::symlink(target, link)
    }
}
