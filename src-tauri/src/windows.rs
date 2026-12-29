use std::{collections::HashMap, sync::{LazyLock, Mutex}};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder};

pub fn is_wiki(label: &str) -> bool {
    label == "main" || label.starts_with("wiki-")
}

pub fn target(app: &AppHandle) -> Option<tauri::Window> {
    app.get_window("main").or_else(|| {
        app.windows().into_values().find(|window| is_wiki(window.label()))
    })
}

#[tauri::command]
pub async fn new_window(app: AppHandle, webview: tauri::Webview) -> Result<(), String> {
    if !is_wiki(webview.label()) {
        return Err("Only a wiki window can open another wiki window.".into());
    }
    let mut config = app.config().app.windows.first().cloned().ok_or("Missing wiki window configuration")?;
    config.label = format!("wiki-{}", uuid::Uuid::new_v4());
    // A revealed debug window may have started with a hidden launch configuration.
    config.visible = true;
    config.focus = true;
    let window = WebviewWindowBuilder::from_config(&app, &config)
        .and_then(|builder| builder.build())
        .map_err(|error| format!("Cannot open window: {error}"))?;
    if let Err(error) = configure(&window) {
        let _ = window.destroy();
        return Err(format!("Cannot initialize window: {error}"));
    }
    Ok(())
}

pub fn configure(window: &WebviewWindow) -> tauri::Result<()> {
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png"))?;
    window.set_icon(icon)?;
    #[cfg(windows)]
    super::disable_webview_find(window);
    #[cfg(all(debug_assertions, not(windows)))]
    window.set_title("ce-wiki (DEV MODE)")?;
    Ok(())
}

static TURNS: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);
pub struct Turn(String);
impl Turn {
    pub fn new(label: &str, turn: &str) -> Self {
        TURNS.lock().unwrap_or_else(|e| e.into_inner()).insert(turn.into(), label.into());
        Self(turn.into())
    }
}
impl Drop for Turn {
    fn drop(&mut self) {
        TURNS.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.0);
    }
}
pub fn emit_turn<T: serde::Serialize + Clone>(app: &AppHandle, turn: &str, event: &str, data: T) -> tauri::Result<()> {
    let label = TURNS.lock().unwrap_or_else(|e| e.into_inner()).get(turn).cloned();
    if let Some(tag) = crate::agents::backend::tag(turn) {
        let mut data = serde_json::to_value(data)?;
        tag.stamp(&mut data);
        return if let Some(label) = label { app.emit_to(label, event, data) } else { app.emit(event, data) };
    }
    if let Some(label) = label { app.emit_to(label, event, data) } else { app.emit(event, data) }
}

pub fn shows_turn(turn: &str) -> bool {
    TURNS.lock().unwrap_or_else(|e| e.into_inner()).contains_key(turn)
}

pub fn verify_turn(label: &str, turn: &str) -> Result<(), String> {
    if TURNS.lock().unwrap_or_else(|e| e.into_inner()).get(turn).is_some_and(|owner| owner != label) {
        return Err("Respond in the window running this turn.".into());
    }
    Ok(())
}

