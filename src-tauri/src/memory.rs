//! Process-tree memory telemetry.
//!
//! A Tauri app's real footprint is not one number. On Windows the shell is
//! `ai-workbench.exe` plus a fan of `msedgewebview2.exe` children (browser,
//! GPU, and one renderer per webview); on macOS it is the app plus
//! `com.apple.WebKit.WebContent` helpers. Reporting only our own RSS would
//! understate usage by an order of magnitude and make the hibernation
//! policy meaningless — so we walk the whole descendant tree.
//!
//! # What the number actually means
//!
//! `sysinfo`'s `Process::memory()` is the **working set** (RSS). Chromium
//! processes share a great deal of mapped memory, and a working set counts
//! those shared pages once per process, so summing across the tree
//! overstates the app's true cost. Measured on an idle release build with
//! zero tabs: 381 MB summed working set vs 206 MB summed private bytes.
//!
//! We keep working set anyway because it is the one metric `sysinfo` reports
//! identically on Windows, macOS and Linux, and because the policy only
//! needs a *consistent* signal to threshold against, not an exact one. Treat
//! the status-bar figure as an upper bound, and read the deltas — how much a
//! hibernation frees — rather than the absolute.
//!
//! Note also that a large fixed floor comes from the WebView2/WebKit runtime
//! itself (browser, GPU, network and storage processes) and exists before a
//! single tab is opened — on Windows that floor is ~380 MB of working set,
//! of which our own Rust process is only ~28 MB. `ramCeilingMb` must be set
//! above that floor or the pressure rule would be permanently tripped.

use std::sync::Mutex;

use serde::Serialize;
use sysinfo::{Pid, ProcessesToUpdate, System};
use tauri::State;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySnapshot {
    /// Resident memory across the shell and every descendant process.
    pub total_mb: f64,
    /// The shell process alone (Rust + the React UI's own webview).
    pub shell_mb: f64,
    /// Everything spawned beneath it — i.e. the embedded pages.
    pub webview_mb: f64,
    pub process_count: usize,
    /// Filled in by the frontend, which knows the tab states.
    pub live_webviews: usize,
    pub ts: u64,
}

/// A single `System` is kept alive across calls; re-creating it every poll
/// would itself allocate several MB and defeat the purpose.
pub struct MemoryProbe(pub Mutex<System>);

impl Default for MemoryProbe {
    fn default() -> Self {
        Self(Mutex::new(System::new()))
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[tauri::command]
pub async fn memory_snapshot(probe: State<'_, MemoryProbe>) -> Result<MemorySnapshot, String> {
    let mut sys = probe.0.lock().map_err(|_| "memory probe poisoned")?;
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let self_pid = Pid::from_u32(std::process::id());

    // Breadth-first walk of the descendant tree. The process table is
    // already in memory, so this is a couple of passes over a few hundred
    // entries — cheap enough to run every few seconds.
    let mut frontier = vec![self_pid];
    let mut tree: Vec<Pid> = vec![self_pid];
    while let Some(parent) = frontier.pop() {
        for (pid, proc_) in sys.processes() {
            if proc_.parent() == Some(parent) && !tree.contains(pid) {
                tree.push(*pid);
                frontier.push(*pid);
            }
        }
    }

    let mut shell_bytes = 0u64;
    let mut child_bytes = 0u64;
    for pid in &tree {
        if let Some(p) = sys.process(*pid) {
            if *pid == self_pid {
                shell_bytes = p.memory();
            } else {
                child_bytes += p.memory();
            }
        }
    }

    const MB: f64 = 1024.0 * 1024.0;
    Ok(MemorySnapshot {
        total_mb: (shell_bytes + child_bytes) as f64 / MB,
        shell_mb: shell_bytes as f64 / MB,
        webview_mb: child_bytes as f64 / MB,
        process_count: tree.len(),
        live_webviews: 0,
        ts: now_ms(),
    })
}

/// Ask the OS to trim our working set.
///
/// After bulk hibernation the pages freed by the destroyed renderers are
/// often still mapped into the shell's working set. This nudges Windows to
/// hand them back immediately instead of at the next memory-pressure event,
/// which makes the status-bar figure match reality. No-op elsewhere.
#[tauri::command]
pub async fn trim_working_set() -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::Win32::System::Threading::{GetCurrentProcess, SetProcessWorkingSetSize};
        // (SIZE_T)-1 for both bounds is the documented "trim now" request.
        unsafe {
            let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
        }
    }
    Ok(())
}
