//! Read existing native chat history alongside daemon sessions.
use super::*;

pub(crate) fn history(
    app: &AppHandle,
    project: &str,
    name: &str,
    id: &str,
    cursor: Option<&Value>,
    limit: Option<u32>,
) -> Result<Option<Value>, String> {
    let path = binding_path(app)?;
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(None);
    }
    selected_record_path(project, "codex", name, id)?;
    crate::agent_runtime::bindings::history(&path, id, project, name, cursor, limit)
}

pub(super) fn binding_path(app: &AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(if cfg!(debug_assertions) {
        "native-threads-dev.sqlite"
    } else {
        "native-threads.sqlite"
    }))
}

#[test]
fn permission_replies_require_matching_ids_and_a_valid_decision() {
    let key = uuid::Uuid::new_v4().to_string();
    pending_permissions().lock().unwrap().insert(
        key.clone(),
        PendingPermission {
            request_id: "request".into(),
            project: "fixture".into(),
            rule: crate::agent_permissions::rule_for(None, "example"),
        },
    );
    assert!(respond_permission(Some(&key), "different", true, None).is_err());
    assert!(respond_permission(Some("wrong"), "request", true, None).is_err());
    assert!(respond_permission(Some(&key), "request", true, Some("invalid".into())).is_err());
    assert!(pending_permissions().lock().unwrap().remove(&key).is_some());
    assert!(respond_permission(Some(&key), "request", true, None).is_err());
}
