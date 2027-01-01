use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};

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
