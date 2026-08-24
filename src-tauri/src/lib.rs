//! AI-Workbench — Tauri v2 backend.
//!
//! Responsibilities:
//!   * own the lifecycle of every embedded AI service's native webview
//!   * expose hibernate / wake / place / inject as commands
//!   * report real process-tree memory so the frontend policy has ground truth
//!   * capture crashes to disk so a silent death becomes a readable report
//!
//! Deliberately *not* here: any business logic. The frontend owns tab state;
//! this layer is a thin, idempotent effect surface over the OS webview API.

mod logging;
mod memory;
mod webview;

use memory::MemoryProbe;
use webview::StartupUrls;
use tauri::{Manager, RunEvent, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Absolutely first: a panic anywhere after this line produces a report.
    // In particular this must precede `.manage(StartupUrls::from_args())`,
    // which runs during builder construction and previously sat outside any
    // panic handler.
    logging::init();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .manage(MemoryProbe::default())
        .manage(StartupUrls::from_args())
        .invoke_handler(tauri::generate_handler![
            webview::wv_create,
            webview::wv_close,
            webview::wv_set_bounds,
            webview::wv_park,
            webview::wv_navigate,
            webview::wv_history,
            webview::wv_eval,
            webview::wv_set_zoom,
            webview::wv_list,
            webview::startup_urls,
            memory::memory_snapshot,
            memory::trim_working_set,
            logging::log_write,
            logging::list_reports,
            logging::read_report,
            logging::clear_reports,
            logging::logs_path,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                // Tear down child webviews explicitly and BEFORE the window
                // goes away. Letting the window drop them can leave orphaned
                // renderer processes alive for several seconds on Windows,
                // and tearing them down mid-destruction is a plausible source
                // of a hard crash — so each step is logged, making a failure
                // here visible in the session log instead of silent.
                let app = window.app_handle();
                let labels: Vec<String> = app
                    .webviews()
                    .keys()
                    .filter(|l| l.as_str() != "main")
                    .cloned()
                    .collect();

                logging::write_line(
                    "info",
                    "shutdown",
                    &format!("close requested, releasing {} child webview(s)", labels.len()),
                );

                for label in labels {
                    if let Some(wv) = app.get_webview(&label) {
                        match wv.close() {
                            Ok(()) => logging::write_line("debug", "shutdown", &format!("closed {label}")),
                            Err(e) => logging::write_line(
                                "warn",
                                "shutdown",
                                &format!("failed to close {label}: {e}"),
                            ),
                        }
                    }
                }
                logging::write_line("info", "shutdown", "child webviews released");
            }
        })
        .setup(|app| {
            app.get_window("main").ok_or_else(|| {
                logging::write_line("FATAL", "setup", "window `main` missing from tauri.conf.json");
                "window `main` is missing from tauri.conf.json"
            })?;

            logging::write_line("info", "setup", "shell window ready");
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building AI-Workbench")
        .run(|_app, event| {
            // A clean exit logs its own end so that a log with no "exiting"
            // line is a reliable signal that the process died unexpectedly.
            if let RunEvent::Exit = event {
                logging::write_line("info", "shutdown", "exiting normally");
            }
        });
}
