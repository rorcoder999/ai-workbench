import { useEffect } from "react";
import { useWorkbench } from "../store/useWorkbenchStore";
import { onWebviewEvent, hostOf } from "../lib/bridge";

/**
 * Bridge native webview lifecycle events into tab state.
 *
 * The child webviews are third-party origins with no IPC access (by design —
 * they must never be able to call our Rust commands). So all status
 * information arrives one-way, emitted by Rust hooks on the webview builder.
 */
export function useWebviewEvents() {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void onWebviewEvent((e) => {
      const store = useWorkbench.getState();
      const tab = store.tabByLabel(e.label);
      if (!tab) return;

      switch (e.kind) {
        case "load-started":
          store.patchTab(tab.id, { status: "loading", error: null });
          break;
        case "load-finished":
          store.patchTab(tab.id, {
            status: store.activeId === tab.id ? "active" : "idle",
            url: e.url || tab.url,
            error: null,
            // Auto-title from the host unless the user renamed the tab.
            title: tab.presetId || tab.title !== hostOf(tab.url)
              ? tab.title
              : hostOf(e.url || tab.url),
          });
          break;
        case "navigated":
          store.patchTab(tab.id, {
            url: e.url || tab.url,
            historyIndex: tab.historyIndex + 1,
          });
          break;
        case "failed":
          store.patchTab(tab.id, {
            status: "error",
            error: e.message ?? "Navigation failed.",
          });
          break;
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => unlisten?.();
  }, []);
}

export interface HotkeyHandlers {
  openPalette: () => void;
  openPrompts: () => void;
  openSettings: () => void;
  newTab: () => void;
}

/** Global keyboard shortcuts. */
export function useHotkeys(h: HotkeyHandlers) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const store = useWorkbench.getState();
      const mod = e.ctrlKey || e.metaKey;
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        h.openPalette();
        return;
      }
      if (mod && e.key.toLowerCase() === "p" && e.shiftKey) {
        e.preventDefault();
        h.openPrompts();
        return;
      }
      if (mod && e.key === ",") {
        e.preventDefault();
        h.openSettings();
        return;
      }
      if (typing) return;

      if (mod && e.key.toLowerCase() === "t") {
        e.preventDefault();
        h.newTab();
      } else if (mod && e.key.toLowerCase() === "w") {
        e.preventDefault();
        if (store.activeId) store.closeTab(store.activeId);
      } else if (mod && e.key.toLowerCase() === "r") {
        e.preventDefault();
        if (store.activeId) void store.history(store.activeId, "reload");
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void store.sleepInactive();
      } else if (mod && e.key === "Tab") {
        e.preventDefault();
        const { tabs, activeId } = store;
        if (!tabs.length) return;
        const i = tabs.findIndex((t) => t.id === activeId);
        const next = tabs[(i + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length]!;
        store.setActive(next.id);
      } else if (mod && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        const idx = Number(e.key) - 1;
        const tab = store.tabs[idx];
        if (tab) store.setActive(tab.id);
      } else if (e.key === "F11") {
        e.preventDefault();
        store.setSetting("zenMode", !store.settings.zenMode);
      } else if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        const t = store.tabs.find((x) => x.id === store.activeId);
        if (t) void store.setZoom(t.id, t.zoom + 0.1);
      } else if (mod && e.key === "-") {
        e.preventDefault();
        const t = store.tabs.find((x) => x.id === store.activeId);
        if (t) void store.setZoom(t.id, t.zoom - 0.1);
      } else if (mod && e.key === "0") {
        e.preventDefault();
        if (store.activeId) void store.setZoom(store.activeId, 1);
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [h]);
}

/** Flush session state on close so nothing is lost on a hard quit. */
export function usePersistOnExit() {
  useEffect(() => {
    const flush = () => useWorkbench.getState().persist();
    window.addEventListener("beforeunload", flush);
    const handle = window.setInterval(flush, 30_000);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.clearInterval(handle);
      flush();
    };
  }, []);
}
