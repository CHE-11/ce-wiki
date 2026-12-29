use serde_json::{Value, json};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

// A nested project may have stricter rules than the enclosing workspace.
pub fn restricted(root: &Path, candidate: &Path, dir: bool) -> bool {
    let Some(relative) = candidate.strip_prefix(root).ok().and_then(Path::to_str) else {
        return true;
    };
    relative.is_empty() || crate::agent_ignore::is_blocked(root, relative, dir)
}

pub fn path(root: &Path, name: &str) -> Result<PathBuf, String> {
    let mut p = root.to_owned();
    if name.is_empty() || name.contains([':', '\\', '\0']) {
        return Err("Use relative paths with /".into());
    }
    for part in name.split('/') {
        if matches!(part, "" | "." | "..")
            || part.eq_ignore_ascii_case(".git")
            || part.ends_with([' ', '.'])
        {
            return Err("Invalid project path".into());
        }
        p.push(part);
        let meta = p.symlink_metadata().map_err(|e| e.to_string())?;
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return Err("Reparse point".into());
            }
        }
        if meta.is_symlink()
            || !(meta.is_dir() || meta.is_file())
            || restricted(root, &p, meta.is_dir())
        {
            return Err("Restricted path".into());
        }
    }
    let real = p.canonicalize().map_err(|e| e.to_string())?;
    if !real.starts_with(root) || real != p {
        return Err("Noncanonical path".into());
    }
    Ok(real)
}
pub(crate) fn text(p: &Path) -> Result<String, String> {
    let f = fs::File::open(p).map_err(|e| e.to_string())?;
    let mut s = String::new();
    f.take(524289)
        .read_to_string(&mut s)
        .map_err(|_| "Unreadable text")?;
    if s.len() > 524288 || s.contains('\0') {
        return Err("Binary or oversized file".into());
    }
    Ok(s)
}
fn read(root: &Path, name: &str, start: usize, count: usize) -> Result<Value, String> {
    let s = text(&path(root, name)?)?;
    let mut iter = s.lines().skip(start.saturating_sub(1));
    let lines: Vec<_> = iter.by_ref().take(count.min(2000)).collect();
    Ok(json!({"path":name,"lines":lines,"truncated":iter.next().is_some()}))
}
pub fn call(
    root: &Path,
    v: &Value,
    check: &dyn Fn() -> Result<(), String>,
) -> Result<Value, String> {
    check()?;
    let a = &v["args"];
    let arg = a[0].as_str().unwrap_or("");
    let method = v["name"].as_str().ok_or("Missing method")?;
    match method {
        "project.read" => read(
            root,
            arg,
            a[1].as_u64().unwrap_or(1) as usize,
            a[2].as_u64().unwrap_or(500) as usize,
        ),
        "project.search" | "project.tree" | "project.list" | "project.glob" => {
            let base = if matches!(method, "project.tree" | "project.list") && !arg.is_empty() {
                path(root, arg)?
            } else {
                root.to_owned()
            };
            let mut builder = ignore::WalkBuilder::new(base);
            builder
                .git_global(false)
                .parents(false)
                .sort_by_file_path(|a, b| a.cmp(b))
                .max_depth(Some(if method == "project.list" { 1 } else { 32 }));
            let walk_root = root.to_owned();
            let ignored = crate::agent_ignore::matcher(root);
            builder.filter_entry(move |entry| {
                if entry.depth() == 0 {
                    return true;
                }
                if entry.path_is_symlink() {
                    return false;
                }
                #[cfg(windows)]
                {
                    use std::os::windows::fs::MetadataExt;
                    if !entry.path().symlink_metadata().is_ok_and(|m| m.file_attributes() & 0x400 == 0) {
                        return false;
                    }
                }
                entry.path().strip_prefix(&walk_root).ok().and_then(Path::to_str)
                    .is_some_and(|rel| !ignored(rel, entry.file_type().is_some_and(|t| t.is_dir())))
            });
            let mut items = Vec::new();
            let mut offset = a[1].as_u64().unwrap_or(0);
            let mut skipped = 0usize;
            let mut truncated = false;
            let mut glob = ignore::overrides::OverrideBuilder::new(root);
            if method == "project.glob" {
                glob.add(arg).map_err(|e| e.to_string())?;
            }
            let glob = glob.build().map_err(|e| e.to_string())?;
            'walk: for (i, item) in builder.build().skip(1).enumerate() {
                if i % 32 == 0 {
                    check()?;
                }
                if i >= 10000 {
                    truncated = true;
                    break;
                }
                let Ok(item) = item else {
                    skipped += 1;
                    continue;
                };
                let p = item.path();
                let Some(rel) = p.strip_prefix(root).ok().and_then(Path::to_str) else {
                    continue;
                };
                let dir = item.file_type().is_some_and(|t| t.is_dir());
                let name = rel.replace('\\', "/");
                if method == "project.glob" && !glob.matched(p, dir).is_whitelist() {
                    continue;
                }
                if method == "project.search" {
                    if dir {
                        continue;
                    }
                    let Ok(s) = path(root, &name).and_then(|p| text(&p)) else {
                        skipped += 1;
                        continue;
                    };
                    for (n, line) in s.lines().enumerate().filter(|(_, s)| s.contains(arg)) {
                        if offset > 0 {
                            offset -= 1;
                            continue;
                        }
                        if items.len() >= 100 {
                            truncated = true;
                            break 'walk;
                        }
                        items.push(json!({"path":name,"line":n+1,"text":line.chars().take(300).collect::<String>(),"clipped":line.chars().count()>300}));
                    }
                } else {
                    if offset > 0 {
                        offset -= 1;
                        continue;
                    }
                    if items.len() >= 200 {
                        truncated = true;
                        break;
                    }
                    items.push(json!({"path":name,"directory":dir}));
                }
            }
            Ok(json!({"items":items,"skipped":skipped,"truncated":truncated}))
        }
        _ => Err("Unknown or unavailable operation".into()),
    }
}
#[test]
fn denied_paths() {
    let root = std::env::current_dir().unwrap().canonicalize().unwrap();
    for bad in [
        "../file",
        "a/../b",
        "/etc",
        ".git/config",
        "C:/file",
        "a:b",
        "a\\b",
    ] {
        assert!(path(&root, bad).is_err());
    }
}
