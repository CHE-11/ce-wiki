//! Isolated HTTP(S) pages for the vault link dialog.

use std::sync::{Mutex, OnceLock};
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::webview::{
    Color, NewWindowFeatures, NewWindowResponse, PermissionKind, PermissionResponse,
    WebviewBuilder, WebviewWindowBuilder,
};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl};
use url::Url;

#[cfg(windows)]
#[path = "browser_media.rs"]
pub(crate) mod media;

#[path = "browser_downloads.rs"]
mod downloads;

const APP_PORTS: [u16; 2] = [1435, 1436];

#[tauri::command]
pub async fn browser_open(
    window: tauri::Window,
    app: AppHandle,
    label: String,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        open_webview(&app, window.label(), &label, &url, x, y, width, height)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn browser_reload(app: AppHandle, label: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || reload_webview(&app, &label))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn browser_close(app: AppHandle, label: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || close_webview(&app, &label))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn browser_open_external(url: String) -> Result<(), String> {
    let page = public_page_url(&url)?;
    crate::files::open_validated_page(&page)
}

#[tauri::command]
pub async fn browser_surface_layout(
    window: tauri::Window,
    app: AppHandle,
    label: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    require_label(&label)?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(page) = app.get_webview(&label) else { return Ok(()) };
        if page.window().label() != window.label() { return Ok(()) }
        if width < 8.0 || height < 8.0 {
            return page.hide().map_err(|error| error.to_string());
        }
        finite_box(x, y, width, height)?;
        place(&page, x, y, width, height)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn open_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

// Tauri installs a document keydown listener that invokes a local-only command.
// Leave the native accelerator's default action intact on remote pages.
pub(crate) const REMOTE_DEVTOOLS_SHORTCUT: &str = r#"
window.addEventListener('keydown', event => {
  if (event.code === 'KeyI' && (event.ctrlKey && event.shiftKey || event.metaKey && event.altKey)) {
    event.stopPropagation();
  }
}, true);
"#;

fn open_webview(
    app: &AppHandle,
    parent: &str,
    label: &str,
    url: &str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let _guard = open_lock()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let label = require_label(label)?;
    let page = public_page_url(url)?;
    let (x, y, width, height) = finite_box(x, y, width, height)?;
    if reuse_webview(app, &label, &page, x, y, width, height)? {
        return Ok(());
    }
    let window = app
        .get_window(parent)
        .ok_or_else(|| "The window is not open.".to_string())?;
    let parsed = Url::parse(&page).map_err(|_| "That address cannot be opened.".to_string())?;
    let app_for_popup = app.clone();
    let owner = label.clone();
    let download = downloads::handler(app, &label);
    let builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed))
        .initialization_script(REMOTE_DEVTOOLS_SHORTCUT)
        .devtools(true)
        .focused(false)
        .background_color(Color(24, 24, 27, 255))
        .on_navigation(|target| public_page_url(target.as_str()).is_ok())
        .on_new_window(move |target, features| {
            open_popup(&app_for_popup, &owner, target, features)
        })
        .on_download(move |_, event| download(event))
        .on_permission_request(|_, kind| browser_permission(kind));
    match window.add_child(
        builder,
        LogicalPosition::new(x, y),
        LogicalSize::new(width, height),
    ) {
        Ok(webview) => {
            #[cfg(windows)]
            {
                media::install(&webview);
            }
            #[cfg(not(windows))]
            let _ = webview;
            Ok(())
        }
        Err(error) => {
            let message = error.to_string();
            if message.contains("already exists")
                && reuse_webview(app, &label, &page, x, y, width, height)?
            {
                return Ok(());
            }
            Err(message)
        }
    }
}

fn popup_navigation_allowed(target: &Url) -> bool {
    target.as_str() == "about:blank" || public_page_url(target.as_str()).is_ok()
}

pub(crate) fn browser_permission(kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Camera | PermissionKind::Microphone => PermissionResponse::Default,
        _ => PermissionResponse::Deny,
    }
}

fn open_popup(
    app: &AppHandle,
    owner: &str,
    target: Url,
    features: NewWindowFeatures,
) -> NewWindowResponse<tauri::Wry> {
    const PREFIX: &str = "browser-popup-";
    static NEXT_POPUP: AtomicUsize = AtomicUsize::new(0);

    if !popup_navigation_allowed(&target)
        || app
            .webview_windows()
            .keys()
            .filter(|label| label.starts_with(PREFIX))
            .count()
            >= 12
    {
        return NewWindowResponse::Deny;
    }

    let label = format!("{PREFIX}{}", NEXT_POPUP.fetch_add(1, Ordering::Relaxed));
    let app_for_popup = app.clone();
    let download = downloads::handler(app, owner);
    let owner = owner.to_owned();
    // Let the engine load the requested URL so it retains the opener and request context.
    let window = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::External(Url::parse("about:blank").expect("valid blank URL")),
    )
    .title("ce-wiki Browser")
    .inner_size(600.0, 750.0)
    .window_features(features)
    .on_navigation(popup_navigation_allowed)
    .on_new_window(move |target, features| open_popup(&app_for_popup, &owner, target, features))
    .on_download(move |_, event| download(event))
    .on_permission_request(|_, kind| browser_permission(kind))
    .build();

    match window {
        Ok(window) => {
            #[cfg(windows)]
            if let Some(page) = app.get_webview(window.label()) {
                media::install(&page);
            }
            NewWindowResponse::Create { window }
        }
        Err(_) => NewWindowResponse::Deny,
    }
}

fn reuse_webview(
    app: &AppHandle,
    label: &str,
    page: &str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<bool, String> {
    let Some(webview) = app.get_webview(label) else {
        return Ok(false);
    };
    place(&webview, x, y, width, height)?;
    if webview_url(&webview).as_deref() != Some(page) {
        navigate_to(&webview, page)?;
    }
    Ok(true)
}

fn reload_webview(app: &AppHandle, label: &str) -> Result<(), String> {
    let label = require_label(label)?;
    let Some(webview) = app.get_webview(&label) else {
        return Ok(());
    };
    webview.reload().map_err(|error| error.to_string())
}

fn close_webview(app: &AppHandle, label: &str) -> Result<(), String> {
    let label = require_label(label)?;
    let Some(webview) = app.get_webview(&label) else {
        return Ok(());
    };
    webview.close().map_err(|error| error.to_string())
}

pub(crate) fn place(
    webview: &tauri::Webview<tauri::Wry>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    if width < 8.0 || height < 8.0 {
        return webview.hide().map_err(|error| error.to_string());
    }
    webview
        .set_position(LogicalPosition::new(x, y))
        .map_err(|error| error.to_string())?;
    webview
        .set_size(LogicalSize::new(width.max(8.0), height.max(8.0)))
        .map_err(|error| error.to_string())?;
    webview.show().map_err(|error| error.to_string())
}

fn navigate_to(webview: &tauri::Webview<tauri::Wry>, page: &str) -> Result<(), String> {
    let parsed = Url::parse(page).map_err(|_| "That address cannot be opened.".to_string())?;
    webview.navigate(parsed).map_err(|error| error.to_string())
}

fn webview_url(webview: &tauri::Webview<tauri::Wry>) -> Option<String> {
    webview
        .url()
        .ok()
        .and_then(|url| public_page_url(url.as_str()).ok())
}

pub(crate) fn require_label(label: &str) -> Result<String, String> {
    let Some(key) = label.strip_prefix("browser-") else {
        return Err("Unknown browser tab.".into());
    };
    if key.len() == 17
        && key.starts_with('b')
        && key.bytes().skip(1).all(|byte| byte.is_ascii_hexdigit())
    {
        Ok(label.to_string())
    } else {
        Err("Unknown browser tab.".into())
    }
}

pub(crate) fn finite_box(x: f64, y: f64, width: f64, height: f64) -> Result<(f64, f64, f64, f64), String> {
    if [x, y, width, height].iter().all(|value| value.is_finite())
        && width > 0.0
        && height > 0.0
        && width < 20_000.0
        && height < 20_000.0
    {
        Ok((x, y, width, height))
    } else {
        Err("The browser pane has no size yet.".into())
    }
}

/// An http(s) page that is not this app's own window.
pub fn public_page_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter an address.".into());
    }
    if trimmed
        .chars()
        .any(|ch| ch.is_control() || ch.is_whitespace())
    {
        return Err("That address cannot be opened.".into());
    }
    let with_scheme = if has_scheme(trimmed) {
        trimmed.to_string()
    } else if looks_like_loopback(trimmed) {
        format!("http://{trimmed}")
    } else {
        format!("https://{trimmed}")
    };
    let url = Url::parse(&with_scheme).map_err(|_| "That address cannot be opened.".to_string())?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("Only http and https pages can be opened.".into());
    }
    let host = url
        .host_str()
        .unwrap_or("")
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if host.is_empty()
        || matches!(
            host.as_str(),
            "tauri.localhost" | "ipc.localhost" | "asset.localhost"
        )
    {
        return Err("That address cannot be opened.".into());
    }
    let port = url.port_or_known_default().unwrap_or(80);
    if APP_PORTS.contains(&port) && is_loopback(&url) {
        return Err("That address is the ce-wiki window.".into());
    }
    Ok(url.to_string())
}

fn looks_like_loopback(raw: &str) -> bool {
    let host_port = raw.split('/').next().unwrap_or("");
    let host = if let Some(rest) = host_port.strip_prefix('[') {
        rest.split(']').next().unwrap_or("")
    } else {
        host_port.split(':').next().unwrap_or("")
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    matches!(host.as_str(), "localhost" | "127.0.0.1" | "::1" | "0.0.0.0")
}

fn has_scheme(value: &str) -> bool {
    let Some((scheme, rest)) = value.split_once(':') else {
        return false;
    };
    if scheme.is_empty() || !scheme.chars().all(|ch| ch.is_ascii_alphabetic()) {
        return false;
    }
    rest.starts_with("//")
        || matches!(
            scheme.to_ascii_lowercase().as_str(),
            "http" | "https" | "file" | "javascript" | "data" | "tauri" | "asset" | "about"
        )
}

fn is_loopback(url: &Url) -> bool {
    match url.host() {
        Some(url::Host::Domain(host)) => host.eq_ignore_ascii_case("localhost"),
        Some(url::Host::Ipv4(ip)) => ip.is_loopback() || ip.is_unspecified(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback() || ip.is_unspecified(),
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_urls_are_http_pages_outside_the_app() {
        assert_eq!(
            public_page_url("example.com").unwrap(),
            "https://example.com/"
        );
        assert_eq!(
            public_page_url("https://example.com/docs").unwrap(),
            "https://example.com/docs"
        );
        assert_eq!(
            public_page_url("localhost:3000").unwrap(),
            "http://localhost:3000/"
        );
        assert!(
            public_page_url("http://127.0.0.1:3000")
                .unwrap()
                .starts_with("http://127.0.0.1:3000")
        );
        assert!(public_page_url("file:///c:/windows").is_err());
        assert!(public_page_url("javascript:alert(1)").is_err());
        assert!(public_page_url("http://localhost:1435/").is_err());
        assert!(public_page_url("http://127.0.0.1:1436/").is_err());
        assert!(public_page_url("https://tauri.localhost/").is_err());
        assert!(public_page_url("   ").is_err());
    }

    #[test]
    fn popup_navigation_allows_blank_and_long_callbacks_but_blocks_app_pages() {
        for (address, allowed) in [
            ("about:blank", true),
            ("http://localhost:1435/", false),
            ("http://localhost:1436/", false),
            ("https://tauri.localhost/", false),
            ("file:///tmp/test.html", false),
        ] {
            assert_eq!(
                popup_navigation_allowed(&Url::parse(address).unwrap()),
                allowed
            );
        }
        let callback = format!("http://localhost:3000/callback?state={}", "a".repeat(3000));
        assert_eq!(public_page_url(&callback).unwrap(), callback);
        assert!(popup_navigation_allowed(&Url::parse(&callback).unwrap()));
    }

    #[test]
    fn link_dialog_only_places_browser_children() {
        assert!(require_label("main").is_err());
        assert!(require_label("browser-b1234567890abcdef").is_ok());
        assert!(finite_box(0.0, 20.0, f64::NAN, 500.0).is_err());
        assert!(finite_box(12.0, 20.0, 720.0, 500.0).is_ok());
    }
}
