//! Native child-webview management.
//!
//! # Why child webviews and not iframes
//!
//! Every hosted AI product (ChatGPT, Claude, Gemini, DeepSeek, Copilot, …)
//! ships `X-Frame-Options: DENY` or CSP `frame-ancestors 'none'`. Those are
//! enforced by the OS WebView itself on the *response*, so no Tauri setting
//! can make an `<iframe>` render them. A child webview created with
//! `Window::add_child` is a **top-level browsing context**, so framing
//! headers simply do not apply to it.
//!
//! # Memory model
//!
//! Each child webview is a full renderer:
//!   * Windows  — its own `msedgewebview2.exe` child process
//!   * macOS    — its own WebKit `com.apple.WebKit.WebContent` process
//!   * Linux    — its own WebKitGTK web process
//!
//! Which means `wv_close` is a genuine memory-reclamation primitive: the OS
//! reclaims the entire renderer working set, not just a JS heap. That is
//! what makes tab hibernation worth doing. Parking (`wv_park`) keeps the
//! process alive but moves it off-screen — fast to return to, but it still
//! costs full RAM, so the frontend treats parked tabs as reclaim candidates.

use serde::{Deserialize, Serialize};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};
use url::Url;

/// Off-screen parking coordinate. Far outside any plausible display area.
const PARK_Y: f64 = -32_000.0;

/// Label of the shell window/webview that hosts the React UI.
const SHELL: &str = "main";

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WebviewEvent {
    label: String,
    kind: &'static str,
    url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

fn emit(app: &AppHandle, label: &str, kind: &'static str, url: String, message: Option<String>) {
    // Deliver only to the shell webview. A plain `emit` would broadcast to
    // every child webview too — i.e. to third-party origins.
    let _ = app.emit_to(
        SHELL,
        "webview://event",
        WebviewEvent {
            label: label.to_string(),
            kind,
            url,
            message,
        },
    );
}

/// Reject anything that is not plain http(s) before it reaches the webview.
fn parse_http_url(raw: &str) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|e| format!("invalid URL: {e}"))?;
    match url.scheme() {
        "http" | "https" => Ok(url),
        other => Err(format!("unsupported scheme `{other}` (use http or https)")),
    }
}

/// Create a child webview and place it over `bounds`.
///
/// Idempotent: if a webview with this label already exists (React StrictMode
/// double-mount, a raced wake) it is repositioned and navigated instead of
/// duplicated. Duplicating would leak a whole renderer process.
#[tauri::command]
pub async fn wv_create(
    app: AppHandle,
    label: String,
    url: String,
    bounds: Bounds,
    user_agent: Option<String>,
    partition: Option<String>,
    zoom: Option<f64>,
) -> Result<(), String> {
    let target = parse_http_url(&url)?;

    if let Some(existing) = app.get_webview(&label) {
        existing
            .set_position(LogicalPosition::new(bounds.x, bounds.y))
            .map_err(|e| e.to_string())?;
        existing
            .set_size(LogicalSize::new(bounds.width, bounds.height))
            .map_err(|e| e.to_string())?;
        existing.navigate(target).map_err(|e| e.to_string())?;
        return Ok(());
    }

    let window = app
        .get_window(SHELL)
        .ok_or_else(|| "shell window is not available".to_string())?;

    let ev_label = label.clone();
    let nav_label = label.clone();
    let app_for_load = app.clone();
    let app_for_nav = app.clone();

    let mut builder = WebviewBuilder::new(label.as_str(), WebviewUrl::External(target))
        // Report load progress back to the shell. Child webviews are
        // third-party origins with no IPC access, so this one-way channel
        // from Rust is the only status signal we get.
        .on_page_load(move |webview, payload| {
            let current = webview
                .url()
                .map(|u| u.to_string())
                .unwrap_or_else(|_| String::new());
            let kind = match payload.event() {
                PageLoadEvent::Started => "load-started",
                PageLoadEvent::Finished => "load-finished",
            };
            emit(&app_for_load, &ev_label, kind, current, None);
        })
        // Allow every http(s) navigation the user initiates inside the page,
        // but block anything trying to escape into another scheme.
        .on_navigation(move |url| {
            let ok = matches!(url.scheme(), "http" | "https");
            if ok {
                emit(
                    &app_for_nav,
                    &nav_label,
                    "navigated",
                    url.to_string(),
                    None,
                );
            }
            ok
        })
        // Suppress `beforeunload` dialogs — a modal from a background webview
        // would block the whole app with no visible owner.
        .initialization_script(
            "window.addEventListener('beforeunload', function(e){ delete e.returnValue; });",
        );

    if let Some(ua) = user_agent {
        builder = builder.user_agent(&ua);
    }

    // Per-tab cookie/storage isolation, so two tabs can hold two different
    // accounts on the same service. WebView2 only; WKWebView has no
    // equivalent public API.
    #[cfg(target_os = "windows")]
    if let Some(part) = partition.as_ref() {
        if let Ok(dir) = app.path().app_local_data_dir() {
            builder = builder.data_directory(dir.join("partitions").join(part));
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = &partition;

    // Breadcrumb before the call, not after: if `add_child` is what takes the
    // process down, the log must already name it.
    crate::logging::write_line(
        "info",
        "webview",
        &format!("creating {label} -> {url} ({}x{})", bounds.width, bounds.height),
    );

    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(bounds.x, bounds.y),
            LogicalSize::new(bounds.width, bounds.height),
        )
        .map_err(|e| {
            let msg = e.to_string();
            crate::logging::write_line("error", "webview", &format!("create {label} failed: {msg}"));
            emit(&app, &label, "failed", url.clone(), Some(msg.clone()));
            msg
        })?;

    crate::logging::write_line("info", "webview", &format!("created {label}"));

    if let Some(z) = zoom {
        let _ = webview.set_zoom(z);
    }

    Ok(())
}

/// Destroy a child webview. **This is the hibernation primitive.**
///
/// Closing releases the renderer process and everything it held: JS heap,
/// DOM, decoded images, GPU surfaces, and the network cache for that origin.
#[tauri::command]
pub async fn wv_close(app: AppHandle, label: String) -> Result<(), String> {
    match app.get_webview(&label) {
        Some(w) => {
            crate::logging::write_line("info", "webview", &format!("hibernating {label}"));
            let r = w.close().map_err(|e| e.to_string());
            if let Err(ref e) = r {
                crate::logging::write_line("warn", "webview", &format!("close {label}: {e}"));
            }
            r
        }
        // Already gone. Idempotent by design — the frontend may race a
        // close against an automatic hibernation tick.
        None => Ok(()),
    }
}

/// Move/resize a child webview so it tracks its pane in the React layout.
#[tauri::command]
pub async fn wv_set_bounds(app: AppHandle, label: String, bounds: Bounds) -> Result<(), String> {
    let w = app
        .get_webview(&label)
        .ok_or_else(|| format!("webview `{label}` no longer exists"))?;
    w.set_position(LogicalPosition::new(bounds.x, bounds.y))
        .map_err(|e| e.to_string())?;
    w.set_size(LogicalSize::new(bounds.width, bounds.height))
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Push a webview off-screen without destroying it.
///
/// Used for background tabs and while a modal is open (native webviews are
/// composited above the HTML document, so an on-screen webview would cover
/// any dialog the shell draws).
#[tauri::command]
pub async fn wv_park(app: AppHandle, label: String) -> Result<(), String> {
    let w = app
        .get_webview(&label)
        .ok_or_else(|| format!("webview `{label}` no longer exists"))?;
    w.set_position(LogicalPosition::new(0.0, PARK_Y))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn wv_navigate(app: AppHandle, label: String, url: String) -> Result<(), String> {
    let target = parse_http_url(&url)?;
    let w = app
        .get_webview(&label)
        .ok_or_else(|| format!("webview `{label}` no longer exists"))?;
    w.navigate(target).map_err(|e| e.to_string())
}

/// Back / forward / reload.
///
/// The webview API exposes no history controls, so we drive the page's own
/// History API. This is also what a browser's buttons ultimately do.
#[tauri::command]
pub async fn wv_history(app: AppHandle, label: String, action: String) -> Result<(), String> {
    let script = match action.as_str() {
        "back" => "history.back()",
        "forward" => "history.forward()",
        "reload" => "location.reload()",
        other => return Err(format!("unknown history action `{other}`")),
    };
    let w = app
        .get_webview(&label)
        .ok_or_else(|| format!("webview `{label}` no longer exists"))?;
    w.eval(script).map_err(|e| e.to_string())
}

/// Run a script inside a child webview. Used for prompt injection.
#[tauri::command]
pub async fn wv_eval(app: AppHandle, label: String, script: String) -> Result<(), String> {
    let w = app
        .get_webview(&label)
        .ok_or_else(|| format!("webview `{label}` no longer exists"))?;
    w.eval(&script).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn wv_set_zoom(app: AppHandle, label: String, zoom: f64) -> Result<(), String> {
    let w = app
        .get_webview(&label)
        .ok_or_else(|| format!("webview `{label}` no longer exists"))?;
    w.set_zoom(zoom.clamp(0.25, 5.0)).map_err(|e| e.to_string())
}

/// URLs passed on the command line as `--open <url>` (repeatable).
///
/// Two jobs: it makes the app usable as a launcher target (`ai-workbench.exe
/// --open https://claude.ai`), and it makes the child-webview creation path —
/// the riskiest code here — reachable without a human clicking, so it can be
/// exercised by an automated smoke test.
///
/// Drained on first read so a reload does not reopen the same tabs.
#[derive(Default)]
pub struct StartupUrls(pub std::sync::Mutex<Vec<String>>);

impl StartupUrls {
    pub fn from_args() -> Self {
        let mut urls = Vec::new();
        let args: Vec<String> = std::env::args().collect();
        let mut i = 0;
        while i < args.len() {
            // Deliberate panic, for verifying that the crash pipeline actually
            // writes a report. Only reachable if a user types this exact flag,
            // and it is the only way to prove the hook end-to-end in a release
            // build — an untested crash handler is not a crash handler.
            if args[i] == "--selftest-panic" {
                panic!("--selftest-panic: intentional panic to verify crash reporting");
            }
            if args[i] == "--open" {
                if let Some(next) = args.get(i + 1) {
                    if parse_http_url(next).is_ok() {
                        urls.push(next.clone());
                    }
                    i += 1;
                }
            }
            i += 1;
        }
        Self(std::sync::Mutex::new(urls))
    }
}

#[tauri::command]
pub async fn startup_urls(state: tauri::State<'_, StartupUrls>) -> Result<Vec<String>, String> {
    let mut guard = state.0.lock().map_err(|_| "startup urls poisoned")?;
    Ok(std::mem::take(&mut *guard))
}

/// Labels of every live child webview. The frontend reconciles against this
/// so a webview that died outside our control cannot be leaked as "live".
#[tauri::command]
pub async fn wv_list(app: AppHandle) -> Vec<String> {
    app.webviews()
        .keys()
        .filter(|l| l.as_str() != SHELL)
        .cloned()
        .collect()
}
