//! Protected paths stay hidden after ignore-file migration.
#[allow(dead_code)]
#[path = "../src/agent_ignore.rs"]
mod agent_ignore;
#[allow(dead_code)]
#[path = "../src/ignore_files.rs"]
mod ignore_files;

#[path = "../src/protection.rs"]
mod protection;

#[test]
fn agent_ignore_migration_preserves_protected_paths() {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let hidden = root.join("internal.txt");
    let visible = root.join("public.txt");
    std::fs::create_dir_all(root.join(".ce-ade")).unwrap();
    std::fs::write(root.join(".ce-ade/.agent_ignore"), "internal.txt\n").unwrap();
    std::fs::write(&hidden, "hidden").unwrap();
    std::fs::write(&visible, "visible").unwrap();
    assert!(!protection::readable_tree(&root, &hidden));
    ignore_files::migrate(&root);
    assert!(root.join(".ce-ade/ignore/.agentignore").is_file());
    assert!(!protection::readable_tree(&root, &hidden));
    assert!(protection::readable_tree(&root, &visible));
    std::fs::remove_dir_all(root).unwrap();
}
