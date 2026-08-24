/**
 * Thin typed wrapper around the Rust command surface.
 *
 * Every function degrades gracefully when running in a plain browser
 * (`pnpm dev` without Tauri), so the whole UI is still developable with
 * hot reload — native tabs simply render their placeholder state.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Bounds, MemorySnapshot, WebviewEvent } from "../types";

export const IS_TAURI =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** A shared UA keeps sites from serving degraded "unsupported browser" pages. */
const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!IS_TAURI) {
    // Browser dev mode: no-op instead of throwing so the shell stays usable.
    return undefined as T;
  }
  return invoke<T>(cmd, args);
}

export interface CreateWebviewArgs {
  label: string;
  url: string;
  bounds: Bounds;
  partition: string | null;
  zoom: number;
}

/** Spawn a native child webview and place it over the given rectangle. */
export const wvCreate = (a: CreateWebviewArgs) =>
  call<void>("wv_create", { ...a, userAgent: DESKTOP_UA });

/**
 * Destroy a native child webview. This is the actual hibernation primitive:
 * on Windows it tears down the msedgewebview2.exe renderer for that tab and
 * returns its entire working set to the OS.
 */
export const wvClose = (label: string) => call<void>("wv_close", { label });

/** Reposition/resize. Also used to park a webview off-screen. */
export const wvSetBounds = (label: string, bounds: Bounds) =>
  call<void>("wv_set_bounds", { label, bounds });

/** Move off-screen without destroying — keeps the page warm for fast switch. */
export const wvPark = (label: string) => call<void>("wv_park", { label });

export const wvNavigate = (label: string, url: string) =>
  call<void>("wv_navigate", { label, url });

export const wvHistory = (label: string, action: "back" | "forward" | "reload") =>
  call<void>("wv_history", { label, action });

export const wvEval = (label: string, script: string) =>
  call<void>("wv_eval", { label, script });

export const wvSetZoom = (label: string, zoom: number) =>
  call<void>("wv_set_zoom", { label, zoom });

/** Labels of every child webview currently alive on the Rust side. */
export const wvList = () => call<string[]>("wv_list").then((v) => v ?? []);

/**
 * URLs passed as `--open <url>` on the command line. Drained by the backend,
 * so calling twice does not reopen the same tabs.
 */
export const startupUrls = () =>
  call<string[]>("startup_urls").then((v) => v ?? []);

/** Roll-up of RSS across the shell process and all webview children. */
export const memorySnapshot = () =>
  call<MemorySnapshot | null>("memory_snapshot").then((v) => v ?? null);

/**
 * Ask the OS to trim the shell's working set (Windows only; a no-op
 * elsewhere). Cheap, and visibly drops RSS after bulk hibernation.
 */
export const trimWorkingSet = () => call<void>("trim_working_set");

// --- diagnostics ------------------------------------------------------

export type LogLevel = "error" | "warn" | "info" | "debug";

export interface ReportSummary {
  name: string;
  kind: "crash" | "session";
  sizeBytes: number;
  modifiedMs: number;
  preview: string;
}

/**
 * Write a breadcrumb to the session log.
 *
 * Fire-and-forget on purpose: a logger that can reject would need a catch at
 * every call site, and a failed log must never break the action being logged.
 */
export function logWrite(level: LogLevel, source: string, message: string) {
  if (!IS_TAURI) {
    if (level === "error") console.error(`[${source}]`, message);
    return;
  }
  void invoke("log_write", { level, source, message }).catch(() => {});
}

export const listReports = () =>
  call<ReportSummary[]>("list_reports").then((v) => v ?? []);

export const readReport = (name: string) =>
  call<string>("read_report", { name });

export const clearReports = () => call<number>("clear_reports").then((v) => v ?? 0);

export const logsPath = () => call<string>("logs_path");

/** Subscribe to native webview lifecycle events. */
export async function onWebviewEvent(
  handler: (e: WebviewEvent) => void,
): Promise<UnlistenFn> {
  if (!IS_TAURI) return () => {};
  return listen<WebviewEvent>("webview://event", (e) => handler(e.payload));
}

/** Reject anything that is not plain http(s) before it reaches Rust. */
export function normaliseUrl(input: string): { url: string } | { error: string } {
  const raw = input.trim();
  if (!raw) return { error: "URL is empty." };
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { error: `"${raw}" is not a valid URL.` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: `Unsupported scheme "${parsed.protocol}" — use http or https.` };
  }
  return { url: parsed.toString() };
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
