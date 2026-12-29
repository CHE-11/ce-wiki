use crate::{app_settings, fs_edit::atomic_write, project_ade::project_key};
use std::{fs, path::Path};
use uuid::Uuid;

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

static OWNERS: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

fn identity_lock() -> Result<fs::File, String> {
    let dir = app_settings::default_settings_folder();
    lock_in(&dir)
}

fn lock_in(dir: &Path) -> Result<fs::File, String> {
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let guard = fs::File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join("identity.lock"))
        .map_err(|e| e.to_string())?;
    guard.lock().map_err(|e| e.to_string())?;
    Ok(guard)
}

pub fn session_owner(record: &str, cwd: &str, project: &str) -> bool {
    let owners = OWNERS.lock().unwrap_or_else(|e| e.into_inner());
    let expected = owners.get(&project_key(project));
    if let Some(owner) = owners.get(&format!("chat:{record}")) {
        if let Some(expected) = expected {
            return owner == expected;
        }
    }
    cwd.is_empty() || project_key(cwd) == project_key(project)
}

pub fn remember_chat(project: &str, record: &str) -> Result<(), String> {
    let id = owner(project);
    if Uuid::parse_str(&id).is_err() || record.is_empty() {
        return Ok(());
    }
    let key = format!("chat:{record}");
    if OWNERS.lock().unwrap_or_else(|e| e.into_inner()).get(&key) == Some(&id) {
        return Ok(());
    }
    let _guard = identity_lock()?;
    let mut registry = load_registry()?;
    if registry.get(&key).is_some_and(|existing| existing != &id) {
        return Err("Chat belongs to another project.".into());
    }
    registry.insert(key.clone(), id.clone());
    save_registry(&registry)?;
    OWNERS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(key, id);
    Ok(())
}

fn load_registry() -> Result<HashMap<String, String>, String> {
    let path = app_settings::default_settings_folder().join("project-identities.json");
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn save_registry(registry: &HashMap<String, String>) -> Result<(), String> {
    let path = app_settings::default_settings_folder().join("project-identities.json");
    atomic_write(
        &path,
        &serde_json::to_vec(registry).map_err(|e| e.to_string())?,
    )
}

pub fn registered_id(path: &str) -> Option<String> {
    OWNERS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&project_key(path))
        .cloned()
}

pub fn owner(path: &str) -> String {
    registered_id(path).unwrap_or_else(|| project_key(path))
}
