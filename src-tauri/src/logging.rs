//! Crash reporting and diagnostics.
//!
//! # Why this exists
//!
//! A release build is compiled with `windows_subsystem = "windows"`, so it has
//! no console. Anything written to stderr — including the message Rust prints
//! when it panics — goes nowhere. Combined with `panic = "abort"` (now
//! removed), a panic used to kill the process with *no* Windows Error
//! Reporting entry, no dump, and no log: the window simply vanished and there
//! was nothing to diagnose.
//!
//! Everything here exists to make the next crash explainable:
//!
//!   * a panic hook that captures payload, location and backtrace to disk
//!     before the process dies
//!   * a rolling session log the frontend also writes to, so the last actions
//!     before a crash are visible
//!   * commands that let the UI list, read and export those reports
//!
//! Logs live beside the app's data, never in the project directory:
//! `%LOCALAPPDATA%\com.aiworkbench.desktop\logs\`.

use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use serde::Serialize;


/// Resolved once at startup. The panic hook has no access to `AppHandle`, so
/// the directory must be discoverable from a static.
static LOG_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Handle to the current session log. Behind a mutex because both the Rust
/// side and frontend-forwarded events write to it.
static SESSION_LOG: OnceLock<Mutex<Option<File>>> = OnceLock::new();

/// Keep the last N session logs and crash reports; delete older ones so the
/// directory cannot grow without bound.
const KEEP_SESSIONS: usize = 10;
const KEEP_CRASHES: usize = 25;
/// Truncate any single log to this size to survive a runaway log loop.
const MAX_LOG_BYTES: u64 = 4 * 1024 * 1024;

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Filename-safe, sortable timestamp. Avoids `chrono` for one string.
fn stamp() -> String {
    let ms = now_ms();
    let secs = ms / 1000;
    let days = secs / 86_400;
    let tod = secs % 86_400;
    // Days since epoch -> civil date (Howard Hinnant's algorithm).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    // Trailing Z is not decoration: this is UTC, and a reader comparing a
    // crash timestamp against their wall clock would otherwise be silently
    // off by their whole timezone offset.
    format!(
        "{:04}{:02}{:02}-{:02}{:02}{:02}Z",
        y,
        m,
        d,
        tod / 3600,
        (tod % 3600) / 60,
        tod % 60
    )
}

pub fn log_dir() -> Option<&'static PathBuf> {
    LOG_DIR.get()
}

/// Append one line to the session log. Never panics — a logger that can crash
/// the app it is meant to diagnose is worse than no logger.
pub fn write_line(level: &str, source: &str, message: &str) {
    let Some(cell) = SESSION_LOG.get() else { return };
    let Ok(mut guard) = cell.lock() else { return };
    let Some(file) = guard.as_mut() else { return };

    if file.metadata().map(|m| m.len()).unwrap_or(0) > MAX_LOG_BYTES {
        // Stop writing rather than fill the disk. The panic hook still writes
        // its own separate file, so crashes remain visible.
        return;
    }

    let line = format!(
        "{} [{:>5}] {:<10} {}\n",
        stamp(),
        level,
        source,
        message.replace('\n', "\n                                ")
    );
    let _ = file.write_all(line.as_bytes());
    let _ = file.flush();
}

/// Delete all but the newest `keep` files matching `prefix`.
fn prune(dir: &PathBuf, prefix: &str, keep: usize) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    let mut files: Vec<_> = entries
        .flatten()
        .filter(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with(prefix)
        })
        .collect();
    if files.len() <= keep {
        return;
    }
    files.sort_by_key(|e| {
        e.metadata()
            .and_then(|m| m.modified())
            .unwrap_or(std::time::SystemTime::UNIX_EPOCH)
    });
    for old in files.iter().take(files.len() - keep) {
        let _ = fs::remove_file(old.path());
    }
}

/// Must match `identifier` in tauri.conf.json — this is how we resolve the
/// same directory Tauri would give us, without needing an `AppHandle`.
const IDENTIFIER: &str = "com.aiworkbench.desktop";

/// Resolve the log directory without an `AppHandle`.
///
/// Deliberately not using `app.path()`: an `AppHandle` only exists once the
/// builder has run, so a hook installed from `setup()` cannot cover panics
/// raised while the builder itself is being constructed — including anything
/// in `.manage(...)`. Computing the path from the environment lets logging
/// start on the very first line of `run()`.
fn default_log_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);

    #[cfg(target_os = "macos")]
    let base = std::env::var_os("HOME")
        .map(|h| PathBuf::from(h).join("Library").join("Application Support"));

    #[cfg(all(unix, not(target_os = "macos")))]
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share")));

    base.map(|b| b.join(IDENTIFIER).join("logs"))
}

/// Install the panic hook and open this run's session log.
///
/// Call once, as the *first* statement in `run()`. Anything that panics
/// before this is still invisible, so there should be nothing before it.
pub fn init() {
    let dir = match default_log_dir() {
        Some(d) => d,
        None => return,
    };
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let _ = LOG_DIR.set(dir.clone());

    prune(&dir, "session-", KEEP_SESSIONS);
    prune(&dir, "crash-", KEEP_CRASHES);

    let path = dir.join(format!("session-{}-{}.log", stamp(), std::process::id()));
    let file = OpenOptions::new().create(true).append(true).open(&path).ok();
    let _ = SESSION_LOG.set(Mutex::new(file));

    write_line(
        "info",
        "startup",
        &format!(
            "AI-Workbench {} starting | pid {} | {} {}",
            env!("CARGO_PKG_VERSION"),
            std::process::id(),
            std::env::consts::OS,
            std::env::consts::ARCH
        ),
    );

    // Backtraces are off unless asked for. Without this every crash report
    // would contain a panic message and no frames.
    if std::env::var_os("RUST_BACKTRACE").is_none() {
        std::env::set_var("RUST_BACKTRACE", "1");
    }

    install_panic_hook(dir);
}

fn install_panic_hook(dir: PathBuf) {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        // Payload arrives as &str or String depending on how it was raised.
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "<non-string panic payload>".into());

        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "<unknown location>".into());

        let backtrace = std::backtrace::Backtrace::force_capture();

        let body = format!(
            "AI-Workbench crash report\n\
             =========================\n\
             version   : {}\n\
             timestamp : {}\n\
             pid       : {}\n\
             platform  : {} {}\n\
             thread    : {}\n\
             location  : {}\n\
             panic     : {}\n\n\
             backtrace\n---------\n{:?}\n",
            env!("CARGO_PKG_VERSION"),
            stamp(),
            std::process::id(),
            std::env::consts::OS,
            std::env::consts::ARCH,
            std::thread::current().name().unwrap_or("<unnamed>"),
            location,
            payload,
            backtrace
        );

        // Two destinations on purpose: a standalone crash file that is easy to
        // attach to a bug report, and the session log so the crash appears in
        // sequence with the breadcrumbs that led to it.
        let path = dir.join(format!("crash-{}.log", stamp()));
        if let Ok(mut f) = File::create(&path) {
            let _ = f.write_all(body.as_bytes());
            let _ = f.flush();
        }
        write_line("FATAL", "panic", &body);

        // Preserve default behaviour (stderr print) for `tauri dev`, where a
        // console does exist.
        previous(info);
    }));
}

// ---------------------------------------------------------------- commands

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportSummary {
    pub name: String,
    pub kind: &'static str,
    pub size_bytes: u64,
    pub modified_ms: u64,
    /// First few lines, so the UI can show a meaningful list without opening
    /// every file.
    pub preview: String,
}

/// Write a line to the session log on behalf of the frontend.
///
/// This is how JS errors, unhandled rejections and user actions become
/// breadcrumbs in the same timeline as Rust events.
#[tauri::command]
pub async fn log_write(level: String, source: String, message: String) {
    let lvl = match level.as_str() {
        "error" | "warn" | "info" | "debug" => level,
        _ => "info".to_string(),
    };
    write_line(&lvl, &source, &message);
}

#[tauri::command]
pub async fn list_reports() -> Result<Vec<ReportSummary>, String> {
    let dir = log_dir().ok_or("logging is not initialised")?;
    let entries = fs::read_dir(dir).map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let kind = if name.starts_with("crash-") {
            "crash"
        } else if name.starts_with("session-") {
            "session"
        } else {
            continue;
        };
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        // Read only the head of the file; a session log can be megabytes.
        let preview = File::open(entry.path())
            .map(|f| {
                BufReader::new(f)
                    .lines()
                    .take(8)
                    .map_while(Result::ok)
                    .collect::<Vec<_>>()
                    .join("\n")
            })
            .unwrap_or_default();

        out.push(ReportSummary {
            name,
            kind,
            size_bytes: meta.len(),
            modified_ms,
            preview,
        });
    }

    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    Ok(out)
}

/// Read one report in full, for display or copy-to-clipboard.
#[tauri::command]
pub async fn read_report(name: String) -> Result<String, String> {
    let dir = log_dir().ok_or("logging is not initialised")?;
    // Reject anything that is not a plain filename. Without this, a crafted
    // name could walk out of the log directory and read arbitrary files.
    if name.contains(['/', '\\', ':']) || name.contains("..") {
        return Err("invalid report name".into());
    }
    let path = dir.join(&name);
    if !path.is_file() {
        return Err(format!("no such report: {name}"));
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clear_reports() -> Result<usize, String> {
    let dir = log_dir().ok_or("logging is not initialised")?;
    let mut removed = 0;
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        // Never delete the log this session is actively writing to.
        if name.starts_with("crash-")
            || (name.starts_with("session-")
                && !name.contains(&format!("-{}.log", std::process::id())))
        {
            if fs::remove_file(entry.path()).is_ok() {
                removed += 1;
            }
        }
    }
    Ok(removed)
}

/// Absolute path of the log directory, so the UI can offer "open folder".
#[tauri::command]
pub async fn logs_path() -> Result<String, String> {
    log_dir()
        .map(|p| p.to_string_lossy().to_string())
        .ok_or_else(|| "logging is not initialised".into())
}
