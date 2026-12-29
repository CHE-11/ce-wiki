use std::{collections::HashMap, sync::{LazyLock, Mutex}};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

pub fn target(app: &AppHandle) -> Option<tauri::Window> {
    app.get_window("main")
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

