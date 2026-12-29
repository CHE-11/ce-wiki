//! Debug-only, authenticated bridge to the main ce-wiki webview.
//! The stdio MCP only reads feedback and PNGs. Run Dev also uses /reveal.
use std::net::{Ipv4Addr, TcpListener};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};

use crate::loopback::{HttpRequest, accept_loop, bearer_matches, write_endpoint};

const PORT: u16 = 1436;
const MAX_SNAPSHOT: usize = 512 * 1024;

#[derive(Default)]
pub(crate) struct Feedback {
    latest: Mutex<Option<Snapshot>>,
    updated: Condvar,
}

struct Snapshot {
    at: Instant,
    label: String,
    body: String,
}

impl Feedback {
    fn snapshot(&self, app: &AppHandle, label: &str) -> String {
        let requested = Instant::now();
        let mut latest = self.latest.lock().unwrap_or_else(|e| e.into_inner());
        if latest
            .as_ref()
            .is_none_or(|s| s.label != label || s.at.elapsed() > Duration::from_millis(250))
        {
            drop(latest);
            let _ = app.emit_to(label, "dev-feedback-request", ());
            let guard = self.latest.lock().unwrap_or_else(|e| e.into_inner());
            latest = self
                .updated
                .wait_timeout_while(guard, Duration::from_millis(900), |value| {
                    value
                        .as_ref()
                        .is_none_or(|s| s.label != label || s.at < requested)
                })
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
        latest
            .as_ref()
            .filter(|s| s.label == label)
            .map(|s| s.body.clone())
            .unwrap_or_else(|| r#"{"ready":false}"#.into())
    }
}

#[tauri::command]
pub(crate) fn dev_feedback_push(
    webview: tauri::Webview,
    feedback: tauri::State<'_, Arc<Feedback>>,
    snapshot: Value,
) -> Result<(), String> {
    if !crate::windows::is_wiki(webview.label()) || !snapshot.is_object() {
        return Err("Expected a feedback snapshot from a wiki window.".into());
    }
    let body = snapshot.to_string();
    if body.len() > MAX_SNAPSHOT {
        return Err("Debug snapshot too large.".into());
    }
    *feedback.latest.lock().unwrap_or_else(|e| e.into_inner()) = Some(Snapshot {
        at: Instant::now(),
        label: webview.label().to_string(),
        body,
    });
    feedback.updated.notify_all();
    Ok(())
}

fn endpoint() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/ce-wiki-dev.json")
}

pub(crate) fn clear_endpoint() {
    let path = endpoint();
    if let Ok(bytes) = std::fs::read(&path)
        && let Ok(data) = serde_json::from_slice::<Value>(&bytes)
        && data["pid"] == std::process::id()
    {
        let _ = std::fs::remove_file(path);
    }
}

pub(crate) fn start(app: AppHandle) -> Result<(), String> {
    let feedback = Arc::new(Feedback::default());
    app.manage(Arc::clone(&feedback));
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, PORT))
        .map_err(|error| format!("Could not bind 127.0.0.1:{PORT}: {error}"))?;
    let token = uuid::Uuid::new_v4().simple().to_string();
    write_endpoint(&endpoint(), PORT, &token)?;
    std::thread::Builder::new()
        .name("ce-wiki-dev-feedback".into())
        .spawn(move || {
            accept_loop(listener, move |request| {
                if !bearer_matches(&request.authorization, &token) {
                    return (401, r#"{"error":"unauthorized"}"#.into());
                }
                route(request, &app, &feedback)
            })
        })
        .map_err(|error| {
            clear_endpoint();
            error.to_string()
        })?;
    eprintln!("ce-wiki debug feedback listening on 127.0.0.1:{PORT}");
    Ok(())
}

fn route(request: &HttpRequest, app: &AppHandle, feedback: &Feedback) -> (u16, String) {
    let Some(window) = crate::windows::target(app) else {
        return (503, r#"{"error":"No wiki window available."}"#.into());
    };
    let result = match (request.method.as_str(), request.path.as_str()) {
        ("GET", "/feedback") => return (200, feedback.snapshot(app, window.label())),
        ("GET", "/screenshot") => screenshot(&window),
        ("POST", "/reveal") => crate::reveal_main(&window)
            .map(|_| "true".to_string())
            .map_err(|e| e.to_string()),
        _ => return (404, r#"{"error":"not found"}"#.into()),
    };
    match result {
        Ok(body) => (200, body),
        Err(error) => (503, json!({ "error": error }).to_string()),
    }
}

#[cfg(not(windows))]
fn screenshot(_: &tauri::Window) -> Result<String, String> {
    Err("Debug screenshots require Windows.".into())
}

// Only this fixed viewport capture is available through the bridge.
#[cfg(windows)]
fn screenshot(window: &tauri::Window) -> Result<String, String> {
    use std::sync::mpsc;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;

    if window.is_minimized().map_err(|e| e.to_string())? {
        return Err("The debug window is minimized. Restore it with Run Dev and retry.".into());
    }
    let webview = window
        .app_handle()
        .get_webview(window.label())
        .ok_or("Wiki webview unavailable.")?;
    let (tx, rx) = mpsc::channel();
    webview
        .with_webview(move |platform| {
            let report = tx.clone();
            let started = (|| -> Result<(), String> {
                let controller = platform.controller();
                let core =
                    unsafe { controller.CoreWebView2() }.map_err(|error| error.to_string())?;
                let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                    move |status, json| {
                        let outcome = match status {
                            Ok(()) => Ok(json.to_string()),
                            Err(error) => Err(error.to_string()),
                        };
                        let _ = report.send(outcome);
                        Ok(())
                    },
                ));
                let params_w = windows_core::HSTRING::from(
                    r#"{"format":"png","captureBeyondViewport":false}"#,
                );
                unsafe {
                    core.CallDevToolsProtocolMethod(
                        &windows_core::HSTRING::from("Page.captureScreenshot"),
                        &params_w,
                        &handler,
                    )
                }
                .map_err(|error| error.to_string())
            })();
            if let Err(error) = started {
                let _ = tx.send(Err(error));
            }
        })
        .map_err(|error| error.to_string())?;
    rx.recv_timeout(Duration::from_secs(12))
        .map_err(|_| "The page did not answer.".to_string())?
}
