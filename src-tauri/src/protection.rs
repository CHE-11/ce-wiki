use std::path::Path;
pub(crate) fn sensitive(path: &Path) -> bool {
    path.iter().any(|part| {
        let name = part.to_string_lossy().to_ascii_lowercase();
        let name = name
            .split(':')
            .next()
            .unwrap_or_default()
            .trim_end_matches([' ', '.']);
        matches!(
            name,
            ".env"
                | ".ssh"
                | ".aws"
                | ".azure"
                | ".gnupg"
                | ".npmrc"
                | ".netrc"
                | ".git-credentials"
                | "credentials"
                | "credentials.json"
                | "auth.json"
                | "id_rsa"
                | "id_ed25519"
                | "id_ecdsa"
                | ".docker"
                | ".kube"
        ) || name.starts_with(".env.")
            || name.ends_with(".env")
            || [".pem", ".key", ".p12", ".pfx"]
                .iter()
                .any(|ext| name.ends_with(ext))
    })
}

// A provider search cannot apply ce-wiki's exclusions. Only hand it a directory
// when the entire tree can be checked. Bound the work for large repositories.
pub(crate) fn readable_tree(root: &Path, target: &Path) -> bool {
    check_tree(root, target, None)
}

fn check_tree(root: &Path, target: &Path, original: Option<&Path>) -> bool {
    let Ok(root) = root.canonicalize() else {
        return false;
    };
    let Ok(real) = target.canonicalize() else {
        return false;
    };
    if sensitive(target) || !real.starts_with(&root) {
        return false;
    }
    let ignored = crate::agent_ignore::matcher(&root);
    let inherited = original.map(crate::agent_ignore::matcher);
    let mut pending = vec![real.clone()];
    let mut remaining = 8192usize;
    while let Some(path) = pending.pop() {
        let Ok(meta) = path.symlink_metadata() else {
            return false;
        };
        #[cfg(windows)]
        if std::os::windows::fs::MetadataExt::file_attributes(&meta) & 0x400 != 0 {
            return false;
        }
        let Ok(relative) = path.strip_prefix(&root) else {
            return false;
        };
        let relative = relative.to_string_lossy();
        if sensitive(&path)
            || ignored(&relative, meta.is_dir())
            || inherited
                .as_ref()
                .is_some_and(|check| check(&relative, meta.is_dir()))
        {
            return false;
        }
        if meta.is_file() {
            continue;
        }
        if !meta.is_dir() {
            return false;
        }
        // Generated folders make a normal checkout larger than the walk bound.
        // Skip them unless the agent asked to search that folder itself.
        if path != real && generated_dir(&path) {
            continue;
        }
        let Ok(entries) = path.read_dir() else {
            return false;
        };
        for entry in entries {
            let Ok(entry) = entry else { return false };
            if remaining == 0 {
                return false;
            }
            remaining -= 1;
            pending.push(entry.path());
        }
    }
    true
}

fn generated_dir(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| matches!(name, ".git" | "node_modules" | "target" | "dist"))
}
