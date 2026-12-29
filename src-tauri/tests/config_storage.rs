#[path = "../src/local_config.rs"]
mod local_config;

fn test_home() -> std::path::PathBuf {
    static DIR: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();
    DIR.get_or_init(|| {
        std::env::temp_dir().join(format!("ce-wiki-config-test-{}", uuid::Uuid::new_v4()))
    })
    .clone()
}
mod app_storage {
    pub fn local() -> std::path::PathBuf {
        super::test_home().join("local")
    }
}
mod fs_edit {
    pub fn atomic_write(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
        assert!(
            path.starts_with(super::test_home())
                || (path.parent().and_then(|p| p.parent()) == Some(std::env::temp_dir().as_path())
                    && path
                        .parent()
                        .unwrap()
                        .file_name()
                        .unwrap()
                        .to_string_lossy()
                        .starts_with("storage-"))
        );
        std::fs::write(path, bytes).map_err(|e| e.to_string())
    }
}

#[test]
fn machine_settings_follow_a_moved_wiki_config() {
    let original = test_home().join("ce-wiki.json");
    let moved = test_home().join("moved.json");
    let mut config = serde_json::json!({
        "theme": "dark",
        "agents": { "permissionMode": "read-project-strict" }
    });
    local_config::commit(&original, &mut config).unwrap();
    assert!(local_config::versioned(&original).unwrap());
    assert!(config["agents"].get("permissionMode").is_none());
    std::fs::rename(&original, &moved).unwrap();
    local_config::follow(&original, &moved).unwrap();
    assert!(!local_config::active(&original));
    assert!(local_config::active(&moved));
    local_config::hydrate(&moved, &mut config).unwrap();
    assert_eq!(config["agents"]["permissionMode"], "read-project-strict");
    assert_eq!(config["theme"], "dark");
}
