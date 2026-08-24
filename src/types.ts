/**
 * Shared domain types for AI-Workbench.
 *
 * The single most important type here is `TabStatus`. It encodes the memory
 * lifecycle of a tab, and every RAM optimisation in the app is a transition
 * between two of these states.
 */

/**
 * Memory lifecycle of a tab.
 *
 *   cold      Metadata only. Never opened, or explicitly reset. Costs ~200
 *             bytes of JS heap. No webview process exists.
 *   loading   A webview process has been spawned and is fetching/painting.
 *   active    Live webview, currently visible in a viewport pane.
 *   idle      Live webview, resident in memory but parked off-screen.
 *             Still costs full renderer RAM — this is the state the memory
 *             manager hunts for.
 *   sleeping  Webview process destroyed, metadata (title/url/history)
 *             retained. Returns to `loading` on wake. This is where the
 *             RAM actually comes back.
 *   error     Load failed (bad URL, DNS, refused connection). No live
 *             process; `error` field carries the reason.
 */
export type TabStatus =
  | "cold"
  | "loading"
  | "active"
  | "idle"
  | "sleeping"
  | "error";

/**
 * How a tab renders its content.
 *
 *   native   A real OS child webview (WebView2 / WKWebView / WebKitGTK)
 *            created by the Rust backend and positioned over a reserved
 *            rectangle in our DOM. This is a top-level browsing context, so
 *            `X-Frame-Options` and CSP `frame-ancestors` do not apply.
 *            Required for ChatGPT, Claude, Gemini, DeepSeek, etc.
 *   iframe   An in-document <iframe>. Cheaper to create and destroy, shares
 *            the shell's renderer process, but is blocked by framing headers
 *            on virtually every hosted AI product. Use for local web UIs
 *            (Open WebUI, LM Studio, ComfyUI) and self-hosted endpoints.
 */
export type RenderMode = "native" | "iframe";

/** Which viewport pane a tab is bound to when split view is on. */
export type Pane = "primary" | "secondary";

export type SplitMode = "single" | "vertical" | "horizontal";

export type ThemeName = "oled" | "dark" | "light";

/** A DOM rectangle in CSS/logical pixels, relative to the window client area. */
export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Everything we keep about a tab.
 *
 * This object is deliberately small and fully serialisable: it is what
 * survives when the heavyweight webview is destroyed during hibernation,
 * and it is what gets written to disk for session restore.
 */
export interface TabMeta {
  id: string;
  /** Webview label used by the Rust side. Always `tab-${id}`. */
  label: string;
  title: string;
  /** Current URL. Updated from navigation events on the native webview. */
  url: string;
  /** URL the tab was created with; "Home" navigates back to this. */
  homeUrl: string;
  presetId: string | null;
  status: TabStatus;
  mode: RenderMode;
  pinned: boolean;
  /** Pinned + muted tabs are exempt from automatic hibernation. */
  neverSleep: boolean;
  createdAt: number;
  /** Epoch ms of the last time this tab was the active tab. Drives auto-sleep. */
  lastActiveAt: number;
  /** Epoch ms the tab entered `sleeping`. Used for the "asleep for 12m" label. */
  sleptAt: number | null;
  /** Monotonic counter of navigations; lets us restore scroll position later. */
  historyIndex: number;
  /** Webview zoom factor, 0.5–2.0. Persisted per tab. */
  zoom: number;
  /**
   * Isolated cookie/storage partition. Two tabs with different partitions can
   * be signed into two different accounts on the same service.
   */
  partition: string | null;
  error: string | null;
  accent: string;
}

export interface WorkbenchSettings {
  theme: ThemeName;
  /**
   * Shell UI scale, 0.8–1.5. Applied as CSS `zoom` on the document root, so
   * every px dimension scales together. Note this changes the values
   * `getBoundingClientRect()` returns, which is exactly what we want: the
   * native webview must be placed at the *rendered* position, not the
   * pre-zoom one.
   */
  uiScale: number;
  ribbonCollapsed: boolean;
  splitMode: SplitMode;
  /** Automatically hibernate tabs that have been inactive too long. */
  autoSleepEnabled: boolean;
  /** Inactivity threshold in minutes before a tab is hibernated. */
  autoSleepMinutes: number;
  /** Also hibernate the least-recently-used tab when RAM crosses the ceiling. */
  sleepOnRamPressure: boolean;
  /** RAM ceiling in MB for the whole process tree. */
  ramCeilingMb: number;
  /** Hard cap on simultaneously live webviews. 0 disables the cap. */
  maxLiveTabs: number;
  /** Pinned tabs are exempt from every automatic hibernation rule. */
  keepPinnedAwake: boolean;
  /** Restore the previously open tab set on launch (as `cold`, not loaded). */
  restoreSession: boolean;
  /** Append prompt injections instead of replacing the composer contents. */
  injectAppend: boolean;
  /** Press the site's send button after injecting. */
  injectAutoSend: boolean;
  zenMode: boolean;
}

/** Rolled-up RSS across the shell process and every webview child process. */
export interface MemorySnapshot {
  totalMb: number;
  shellMb: number;
  webviewMb: number;
  processCount: number;
  liveWebviews: number;
  ts: number;
}

export interface Preset {
  id: string;
  name: string;
  url: string;
  /** Brand-ish accent used for the tab dot and launcher tile. */
  accent: string;
  mode: RenderMode;
  hint?: string;
  /** Lucide icon name is resolved in the component layer, not here. */
  glyph: string;
}

export interface PromptTemplate {
  id: string;
  title: string;
  body: string;
  category: string;
  /** `{{name}}` placeholders discovered in `body`, filled before injection. */
  vars: string[];
}

/** Payload emitted by the Rust side for native webview lifecycle events. */
export interface WebviewEvent {
  label: string;
  kind: "load-started" | "load-finished" | "navigated" | "failed";
  url: string;
  message?: string;
}
