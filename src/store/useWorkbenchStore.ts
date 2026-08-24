import { create } from "zustand";
import type {
  Bounds,
  MemorySnapshot,
  Pane,
  Preset,
  PromptTemplate,
  SplitMode,
  TabMeta,
  TabStatus,
  ThemeName,
  WorkbenchSettings,
} from "../types";
import {
  hostOf,
  normaliseUrl,
  wvClose,
  wvCreate,
  wvEval,
  wvHistory,
  wvNavigate,
  wvPark,
  wvSetBounds,
  wvSetZoom,
  trimWorkingSet,
} from "../lib/bridge";
import { buildInjectionScript } from "../lib/injectors";
import { DEFAULT_TEMPLATES, extractVars, presetById } from "../lib/presets";

const TABS_KEY = "awb.tabs.v1";
const SETTINGS_KEY = "awb.settings.v1";
const TEMPLATES_KEY = "awb.templates.v1";

export const DEFAULT_SETTINGS: WorkbenchSettings = {
  theme: "oled",
  uiScale: 1,
  ribbonCollapsed: false,
  splitMode: "single",
  autoSleepEnabled: true,
  autoSleepMinutes: 10,
  sleepOnRamPressure: true,
  // Calibrated against a measured baseline. An idle shell with zero tabs
  // already sums ~380 MB of working set in a release build (~850 MB under
  // `tauri dev`, which adds a second renderer, HMR and source maps). Almost
  // all of it is fixed WebView2 runtime processes — browser, GPU, network,
  // storage — not anything we allocate. A ceiling at or below that floor
  // would leave the pressure rule permanently tripped, so 2500 sits well
  // clear of it and still bites before a tab sprawl gets out of hand.
  ramCeilingMb: 2500,
  maxLiveTabs: 4,
  keepPinnedAwake: true,
  restoreSession: true,
  injectAppend: false,
  injectAutoSend: false,
  zenMode: false,
};

/** Statuses in which a real webview process exists and is costing RAM. */
const LIVE: ReadonlySet<TabStatus> = new Set(["loading", "active", "idle"]);
export const isLive = (t: TabMeta) => LIVE.has(t.status);

let seq = 0;
const nextId = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

interface Toast {
  id: string;
  text: string;
  tone: "info" | "ok" | "warn" | "error";
}

interface WorkbenchState {
  tabs: TabMeta[];
  activeId: string | null;
  /** Second pane's tab when split view is on. */
  secondaryId: string | null;
  settings: WorkbenchSettings;
  templates: PromptTemplate[];
  memory: MemorySnapshot | null;
  /** Measured rectangles of the viewport panes, in CSS px. */
  bounds: Record<Pane, Bounds | null>;
  /**
   * Number of open modals/menus. Native webviews float above our DOM, so
   * while this is > 0 every webview is parked off-screen — otherwise a
   * dialog would render *behind* the embedded page.
   */
  overlayDepth: number;
  toasts: Toast[];
  hydrated: boolean;

  // --- lifecycle -------------------------------------------------------
  hydrate: () => void;
  persist: () => void;

  // --- tabs ------------------------------------------------------------
  addTab: (opts: {
    url?: string;
    preset?: Preset;
    title?: string;
    activate?: boolean;
    partition?: string | null;
  }) => string | null;
  closeTab: (id: string) => void;
  closeOthers: (id: string) => void;
  setActive: (id: string, pane?: Pane) => void;
  reorderTab: (fromId: string, toId: string) => void;
  togglePin: (id: string) => void;
  toggleNeverSleep: (id: string) => void;
  renameTab: (id: string, title: string) => void;
  patchTab: (id: string, patch: Partial<TabMeta>) => void;
  tabByLabel: (label: string) => TabMeta | undefined;

  // --- memory lifecycle ------------------------------------------------
  wakeTab: (id: string) => Promise<void>;
  sleepTab: (id: string, reason?: string) => Promise<void>;
  sleepInactive: () => Promise<number>;
  sleepAll: () => Promise<number>;
  setMemory: (m: MemorySnapshot | null) => void;

  // --- navigation ------------------------------------------------------
  navigate: (id: string, url: string) => Promise<void>;
  history: (id: string, action: "back" | "forward" | "reload") => Promise<void>;
  setZoom: (id: string, zoom: number) => Promise<void>;

  // --- prompts ---------------------------------------------------------
  injectPrompt: (text: string, targetId?: string) => Promise<void>;
  broadcastPrompt: (text: string) => Promise<number>;
  /** `vars` is always recomputed from `body`; whatever is passed is ignored. */
  saveTemplate: (tpl: PromptTemplate) => void;
  deleteTemplate: (id: string) => void;

  // --- layout / settings ----------------------------------------------
  setBounds: (pane: Pane, b: Bounds | null) => void;
  syncLayout: () => Promise<void>;
  setSetting: <K extends keyof WorkbenchSettings>(
    key: K,
    value: WorkbenchSettings[K],
  ) => void;
  setTheme: (t: ThemeName) => void;
  setSplitMode: (m: SplitMode) => void;
  pushOverlay: () => void;
  popOverlay: () => void;

  toast: (text: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: string) => void;
}

/** Off-screen parking spot. Far enough out that no display can show it. */
const PARKED: Bounds = { x: 0, y: -32000, width: 800, height: 600 };

/**
 * Apply shell UI scale.
 *
 * `zoom` (not `transform: scale`) because zoom participates in layout: the
 * document reflows to the scaled size instead of being visually stretched,
 * and `getBoundingClientRect()` reports the rendered geometry — which is what
 * the native webview placement depends on.
 */
export function applyUiScale(scale: number) {
  const clamped = Math.min(1.5, Math.max(0.8, scale || 1));
  document.documentElement.style.zoom = clamped === 1 ? "" : String(clamped);
}

function makeTab(opts: {
  url: string;
  title: string;
  preset?: Preset;
  partition?: string | null;
}): TabMeta {
  const id = nextId();
  return {
    id,
    label: `tab-${id}`,
    title: opts.title,
    url: opts.url,
    homeUrl: opts.url,
    presetId: opts.preset?.id ?? null,
    status: "cold",
    mode: opts.preset?.mode ?? "native",
    pinned: false,
    neverSleep: false,
    createdAt: Date.now(),
    lastActiveAt: Date.now(),
    sleptAt: null,
    historyIndex: 0,
    zoom: 1,
    partition: opts.partition ?? null,
    error: null,
    accent: opts.preset?.accent ?? "#6b7280",
  };
}

export const useWorkbench = create<WorkbenchState>()((set, get) => ({
  tabs: [],
  activeId: null,
  secondaryId: null,
  settings: DEFAULT_SETTINGS,
  templates: DEFAULT_TEMPLATES,
  memory: null,
  bounds: { primary: null, secondary: null },
  overlayDepth: 0,
  toasts: [],
  hydrated: false,

  // ---------------------------------------------------------------- state

  hydrate: () => {
    let settings = DEFAULT_SETTINGS;
    let tabs: TabMeta[] = [];
    let templates = DEFAULT_TEMPLATES;

    try {
      const s = localStorage.getItem(SETTINGS_KEY);
      if (s) settings = { ...DEFAULT_SETTINGS, ...JSON.parse(s) };
    } catch {
      /* corrupt settings — fall back to defaults */
    }

    if (settings.restoreSession) {
      try {
        const raw = localStorage.getItem(TABS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as TabMeta[];
          // Session restore never resurrects a live webview. Everything comes
          // back `cold`: metadata only, zero renderer processes. This is the
          // whole point — a 20-tab session restores in ~0 MB.
          tabs = parsed.map((t) => ({
            ...t,
            status: "cold" as TabStatus,
            error: null,
            sleptAt: null,
          }));
        }
      } catch {
        /* corrupt session — start clean */
      }
    }

    try {
      const raw = localStorage.getItem(TEMPLATES_KEY);
      if (raw) templates = JSON.parse(raw) as PromptTemplate[];
    } catch {
      /* keep defaults */
    }

    document.documentElement.setAttribute("data-theme", settings.theme);
    applyUiScale(settings.uiScale);
    set({ settings, tabs, templates, hydrated: true, activeId: null });
  },

  persist: () => {
    const { tabs, settings, templates } = get();
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
      localStorage.setItem(
        TABS_KEY,
        JSON.stringify(
          tabs.map((t) => ({ ...t, status: "cold", error: null, sleptAt: null })),
        ),
      );
    } catch {
      /* quota — non-fatal */
    }
  },

  // ----------------------------------------------------------------- tabs

  addTab: ({ url, preset, title, activate = true, partition = null }) => {
    const target = url ?? preset?.url ?? "";
    const res = normaliseUrl(target);
    if ("error" in res) {
      get().toast(res.error, "error");
      return null;
    }
    const tab = makeTab({
      url: res.url,
      title: title ?? preset?.name ?? hostOf(res.url),
      preset,
      partition,
    });
    set((s) => ({ tabs: [...s.tabs, tab] }));
    if (activate) get().setActive(tab.id);
    else get().persist();
    return tab.id;
  },

  closeTab: (id) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    // Always destroy the webview first; leaking a child webview leaks a
    // whole renderer process.
    if (isLive(tab) && tab.mode === "native") void wvClose(tab.label);

    set((s) => {
      const idx = s.tabs.findIndex((t) => t.id === id);
      const tabs = s.tabs.filter((t) => t.id !== id);
      let activeId = s.activeId;
      let secondaryId = s.secondaryId;
      if (secondaryId === id) secondaryId = null;
      if (activeId === id) {
        const fallback = tabs[Math.min(idx, tabs.length - 1)];
        activeId = fallback?.id ?? null;
      }
      return { tabs, activeId, secondaryId };
    });

    const nextActive = get().activeId;
    if (nextActive) void get().wakeTab(nextActive);
    void get().syncLayout();
    get().persist();
  },

  closeOthers: (id) => {
    const doomed = get().tabs.filter((t) => t.id !== id && !t.pinned);
    for (const t of doomed) get().closeTab(t.id);
  },

  setActive: (id, pane = "primary") => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;

    if (pane === "secondary") {
      set({ secondaryId: id });
    } else {
      set((s) => ({
        activeId: id,
        // Never show the same tab in both panes — one webview cannot occupy
        // two rectangles.
        secondaryId: s.secondaryId === id ? null : s.secondaryId,
      }));
    }

    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === id ? { ...t, lastActiveAt: Date.now() } : t,
      ),
    }));

    void get().wakeTab(id);
    get().persist();
  },

  reorderTab: (fromId, toId) => {
    if (fromId === toId) return;
    set((s) => {
      const tabs = [...s.tabs];
      const from = tabs.findIndex((t) => t.id === fromId);
      const to = tabs.findIndex((t) => t.id === toId);
      if (from < 0 || to < 0) return s;
      const [moved] = tabs.splice(from, 1);
      tabs.splice(to, 0, moved!);
      return { tabs };
    });
    get().persist();
  },

  togglePin: (id) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t)),
    }));
    // Keep pinned tabs at the front, mirroring browser behaviour.
    set((s) => ({
      tabs: [...s.tabs].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || 0,
      ),
    }));
    get().persist();
  },

  toggleNeverSleep: (id) => {
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === id ? { ...t, neverSleep: !t.neverSleep } : t,
      ),
    }));
    get().persist();
  },

  renameTab: (id, title) => {
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === id ? { ...t, title } : t)),
    }));
    get().persist();
  },

  patchTab: (id, patch) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    })),

  tabByLabel: (label) => get().tabs.find((t) => t.label === label),

  // ------------------------------------------------------- memory lifecycle

  /**
   * Bring a tab into memory.
   *
   * Cold and sleeping tabs both land here; the only difference is that a
   * sleeping tab resumes at its last URL rather than its home URL. This is
   * the lazy-load guarantee: nothing is ever spawned until this runs, and
   * this only runs on an explicit user action (click, hotkey, wake).
   */
  wakeTab: async (id) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;

    if (isLive(tab)) {
      get().patchTab(id, { status: "active", lastActiveAt: Date.now() });
      await get().syncLayout();
      return;
    }

    // iframe tabs have no Rust-side process; mounting the element is enough.
    if (tab.mode === "iframe") {
      get().patchTab(id, {
        status: "loading",
        error: null,
        sleptAt: null,
        lastActiveAt: Date.now(),
      });
      return;
    }

    const pane: Pane = get().secondaryId === id ? "secondary" : "primary";
    const rect = get().bounds[pane] ?? PARKED;

    get().patchTab(id, {
      status: "loading",
      error: null,
      sleptAt: null,
      lastActiveAt: Date.now(),
    });

    try {
      await wvCreate({
        label: tab.label,
        url: tab.url,
        bounds: get().overlayDepth > 0 ? PARKED : rect,
        partition: tab.partition,
        zoom: tab.zoom,
      });
      await get().syncLayout();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      get().patchTab(id, { status: "error", error: message });
      get().toast(`Could not open ${hostOf(tab.url)}: ${message}`, "error");
    }
  },

  /**
   * Hibernate a tab.
   *
   * Destroying the child webview releases the renderer process and its
   * entire heap, GPU surfaces and network cache back to the OS. Only
   * `TabMeta` survives — a few hundred bytes.
   */
  sleepTab: async (id, reason) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab || !isLive(tab)) return;

    if (tab.mode === "native") {
      try {
        await wvClose(tab.label);
      } catch {
        /* already gone — treat as slept */
      }
    }
    get().patchTab(id, { status: "sleeping", sleptAt: Date.now() });

    if (reason) {
      // Only surface automatic hibernation, not user-initiated.
      get().toast(`${tab.title} slept — ${reason}`, "info");
    }
  },

  /** Sleep every live tab that is not currently on screen. */
  sleepInactive: async () => {
    const { tabs, activeId, secondaryId, settings } = get();
    const exempt = new Set([activeId, secondaryId].filter(Boolean) as string[]);
    const victims = tabs.filter(
      (t) =>
        isLive(t) &&
        !exempt.has(t.id) &&
        !t.neverSleep &&
        !(settings.keepPinnedAwake && t.pinned),
    );
    for (const t of victims) await get().sleepTab(t.id);
    if (victims.length) await trimWorkingSet();
    return victims.length;
  },

  sleepAll: async () => {
    const victims = get().tabs.filter(isLive);
    for (const t of victims) await get().sleepTab(t.id);
    if (victims.length) await trimWorkingSet();
    return victims.length;
  },

  setMemory: (m) => set({ memory: m }),

  // ----------------------------------------------------------- navigation

  navigate: async (id, url) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    const res = normaliseUrl(url);
    if ("error" in res) {
      get().toast(res.error, "error");
      return;
    }
    get().patchTab(id, {
      url: res.url,
      historyIndex: tab.historyIndex + 1,
      error: null,
    });
    if (isLive(tab) && tab.mode === "native") {
      await wvNavigate(tab.label, res.url);
    } else {
      await get().wakeTab(id);
    }
  },

  history: async (id, action) => {
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    if (!isLive(tab)) {
      if (action === "reload") await get().wakeTab(id);
      return;
    }
    if (tab.mode === "native") await wvHistory(tab.label, action);
  },

  setZoom: async (id, zoom) => {
    const clamped = Math.min(2, Math.max(0.5, Number(zoom.toFixed(2))));
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;
    get().patchTab(id, { zoom: clamped });
    if (isLive(tab) && tab.mode === "native") {
      await wvSetZoom(tab.label, clamped);
    }
    get().persist();
  },

  // -------------------------------------------------------------- prompts

  injectPrompt: async (text, targetId) => {
    const { activeId, settings } = get();
    const id = targetId ?? activeId;
    if (!id) {
      get().toast("No active tab to inject into.", "warn");
      return;
    }
    const tab = get().tabs.find((t) => t.id === id);
    if (!tab) return;

    // A sleeping target is woken first; injection retries internally while
    // the SPA hydrates, so this is safe to fire immediately after.
    if (!isLive(tab)) await get().wakeTab(id);

    if (tab.mode !== "native") {
      // Cross-origin iframes cannot be scripted. Hand the user the text.
      await navigator.clipboard?.writeText(text).catch(() => {});
      get().toast("Iframe tab — prompt copied to clipboard instead.", "warn");
      return;
    }

    const script = buildInjectionScript(text, tab.url, {
      append: settings.injectAppend,
      autoSend: settings.injectAutoSend,
    });
    try {
      await wvEval(tab.label, script);
      get().toast(`Injected into ${tab.title}`, "ok");
    } catch (e) {
      get().toast(
        `Injection failed: ${e instanceof Error ? e.message : String(e)}`,
        "error",
      );
    }
  },

  /** Fan a single prompt out to every live native tab, for A/B comparison. */
  broadcastPrompt: async (text) => {
    const targets = get().tabs.filter((t) => isLive(t) && t.mode === "native");
    for (const t of targets) await get().injectPrompt(text, t.id);
    if (!targets.length) get().toast("No live tabs to broadcast to.", "warn");
    return targets.length;
  },

  saveTemplate: (tpl) => {
    const withVars: PromptTemplate = { ...tpl, vars: extractVars(tpl.body) };
    set((s) => {
      const idx = s.templates.findIndex((t) => t.id === tpl.id);
      const templates = [...s.templates];
      if (idx >= 0) templates[idx] = withVars;
      else templates.push(withVars);
      return { templates };
    });
    get().persist();
  },

  deleteTemplate: (id) => {
    set((s) => ({ templates: s.templates.filter((t) => t.id !== id) }));
    get().persist();
  },

  // --------------------------------------------------------------- layout

  setBounds: (pane, b) => {
    const prev = get().bounds[pane];
    if (
      prev &&
      b &&
      prev.x === b.x &&
      prev.y === b.y &&
      prev.width === b.width &&
      prev.height === b.height
    ) {
      return; // no-op: avoid an IPC round trip per animation frame
    }
    set((s) => ({ bounds: { ...s.bounds, [pane]: b } }));
    void get().syncLayout();
  },

  /**
   * Reconcile every live native webview with the current layout.
   *
   * This is the single place that decides where a webview physically sits:
   *   - visible in a pane   -> positioned over that pane's rectangle
   *   - live but off-screen -> parked at y = -32000 (still resident)
   *   - overlay open        -> everything parked, so dialogs are not occluded
   *
   * Called on every layout-affecting change. Idempotent by design.
   */
  syncLayout: async () => {
    const { tabs, activeId, secondaryId, bounds, overlayDepth, settings } = get();
    const showSecondary = settings.splitMode !== "single" && !!secondaryId;

    for (const tab of tabs) {
      if (!isLive(tab) || tab.mode !== "native") continue;

      let rect: Bounds | null = null;
      if (overlayDepth === 0) {
        if (tab.id === activeId) rect = bounds.primary;
        else if (showSecondary && tab.id === secondaryId) rect = bounds.secondary;
      }

      try {
        if (rect && rect.width > 1 && rect.height > 1) {
          await wvSetBounds(tab.label, rect);
          if (tab.status !== "active") get().patchTab(tab.id, { status: "active" });
        } else {
          await wvPark(tab.label);
          // `idle` means resident-but-hidden. Still costs RAM, which is
          // exactly what useTabMemoryManager watches for.
          if (tab.status === "active") get().patchTab(tab.id, { status: "idle" });
        }
      } catch {
        // The webview vanished between our read and write (raced with a
        // close). Reflect reality rather than retrying.
        get().patchTab(tab.id, { status: "sleeping", sleptAt: Date.now() });
      }
    }
  },

  setSetting: (key, value) => {
    set((s) => ({ settings: { ...s.settings, [key]: value } }));
    if (key === "uiScale") applyUiScale(value as number);
    get().persist();
    // Scale changes reflow the whole document; let layout settle before we
    // re-measure, otherwise webviews are placed against stale geometry.
    if (key === "uiScale") {
      requestAnimationFrame(() => void get().syncLayout());
    } else {
      void get().syncLayout();
    }
  },

  setTheme: (theme) => {
    document.documentElement.setAttribute("data-theme", theme);
    get().setSetting("theme", theme);
  },

  setSplitMode: (splitMode) => {
    const { tabs, activeId } = get();
    set({ settings: { ...get().settings, splitMode } });
    if (splitMode !== "single" && !get().secondaryId) {
      // Auto-fill the second pane with the next tab so the toggle does
      // something visible on first press.
      const candidate = tabs.find((t) => t.id !== activeId);
      if (candidate) {
        set({ secondaryId: candidate.id });
        void get().wakeTab(candidate.id);
      }
    }
    get().persist();
    void get().syncLayout();
  },

  pushOverlay: () => {
    set((s) => ({ overlayDepth: s.overlayDepth + 1 }));
    void get().syncLayout();
  },

  popOverlay: () => {
    set((s) => ({ overlayDepth: Math.max(0, s.overlayDepth - 1) }));
    void get().syncLayout();
  },

  toast: (text, tone = "info") => {
    const id = nextId();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => get().dismissToast(id), 3600);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

// --- selectors --------------------------------------------------------

/**
 * Non-reactive store access, for event handlers.
 *
 * `useWorkbench()` with no selector subscribes a component to *every* state
 * change — including the memory snapshot that lands every 4 s — so a ribbon
 * that only ever calls actions was re-rendering 15 times a minute for nothing.
 * Action identities are stable for the store's lifetime, so handlers can read
 * them through here and subscribe to nothing.
 */
export const wb = () => useWorkbench.getState();

export const selectActiveTab = (s: WorkbenchState) =>
  s.tabs.find((t) => t.id === s.activeId) ?? null;

export const selectSecondaryTab = (s: WorkbenchState) =>
  s.tabs.find((t) => t.id === s.secondaryId) ?? null;

export const selectLiveCount = (s: WorkbenchState) =>
  s.tabs.filter(isLive).length;

export const selectSleepingCount = (s: WorkbenchState) =>
  s.tabs.filter((t) => t.status === "sleeping").length;

export { presetById };
