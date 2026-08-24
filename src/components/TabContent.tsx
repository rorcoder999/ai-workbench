import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  MoonStar,
  Play,
  RefreshCw,
} from "lucide-react";
import type { Pane, TabMeta } from "../types";
import { isLive, wb } from "../store/useWorkbenchStore";
import { useViewportBounds } from "../hooks/useViewportBounds";
import { IS_TAURI, hostOf } from "../lib/bridge";
import { cx } from "./ui";

/** How long a native tab may sit in `loading` before we call it stuck. */
const LOAD_TIMEOUT_MS = 25_000;

function Placeholder({
  icon,
  title,
  detail,
  action,
  tone = "muted",
}: {
  icon: React.ReactNode;
  title: string;
  detail?: string;
  action?: { label: string; onClick: () => void; icon?: React.ReactNode };
  tone?: "muted" | "danger" | "sleep";
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
      <div
        className={cx(
          "grid h-11 w-11 place-items-center rounded-xl border",
          tone === "danger"
            ? "border-danger/30 bg-danger/10 text-danger"
            : tone === "sleep"
              ? "border-sleep/30 bg-sleep/10 text-sleep"
              : "border-line bg-surface-2 text-muted",
        )}
      >
        {icon}
      </div>
      <div className="space-y-1">
        <p className="text-[13px] font-medium text-ink">{title}</p>
        {detail && (
          <p className="max-w-[420px] text-[11.5px] leading-relaxed text-faint">
            {detail}
          </p>
        )}
      </div>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-1 flex items-center gap-1.5 rounded-md border border-line bg-surface-2 px-3 py-1.5 text-[11.5px] text-ink transition-colors hover:border-accent hover:bg-surface-3"
        >
          {action.icon}
          {action.label}
        </button>
      )}
    </div>
  );
}

/**
 * One viewport pane.
 *
 * For `native` tabs this component renders **nothing** inside the content
 * rect — it is a measured hole. The real page is an OS-level child webview
 * that Rust positions over the measured rectangle. Overlays below are only
 * shown when no live webview is covering the area.
 *
 * For `iframe` tabs the element is mounted here and unmounting it *is* the
 * hibernation: React removing the <iframe> tears down its document, and the
 * shared renderer reclaims the heap on the next GC.
 */
export function TabContent({ tab, pane }: { tab: TabMeta | null; pane: Pane }) {
  const store = wb();
  const showNativeHole = !!tab && tab.mode === "native";
  const ref = useViewportBounds(pane, showNativeHole);
  const [stuck, setStuck] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // Watchdog: a native webview that never fires `load-finished` (dead host,
  // captive portal, DNS blackhole) would otherwise spin forever.
  useEffect(() => {
    setStuck(false);
    if (!tab || tab.status !== "loading") return;
    const h = window.setTimeout(() => setStuck(true), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(h);
  }, [tab?.id, tab?.status, tab?.url]);

  if (!tab) {
    return (
      <div className="grid h-full place-items-center bg-surface-0">
        <Placeholder
          icon={<Play size={18} />}
          title="No tab in this pane"
          detail="Pick a tab from the bar above, or press Ctrl+T to launch a new AI service."
        />
      </div>
    );
  }

  const live = isLive(tab);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-surface-0">
      {/* Address strip — thin, always visible, doubles as the load indicator */}
      <AddressStrip tab={tab} />

      <div ref={ref} className="relative min-h-0 flex-1 overflow-hidden">
        {/* --- iframe path ------------------------------------------------ */}
        {tab.mode === "iframe" && live && (
          <iframe
            ref={iframeRef}
            key={`${tab.id}:${tab.historyIndex}`}
            src={tab.url}
            title={tab.title}
            className="h-full w-full border-0 bg-white"
            // Sandbox is deliberately permissive enough for local web UIs to
            // work, while still denying top-navigation of our shell.
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals"
            referrerPolicy="no-referrer"
            onLoad={() => store.patchTab(tab.id, { status: "active", error: null })}
            onError={() =>
              store.patchTab(tab.id, {
                status: "error",
                error: "The iframe failed to load.",
              })
            }
          />
        )}

        {/* --- overlays --------------------------------------------------- */}
        {tab.status === "cold" && (
          <Placeholder
            icon={<Play size={18} />}
            title={`${tab.title} is not loaded`}
            detail="Lazy loading is on: this tab costs nothing until you open it. Nothing has been fetched and no renderer process exists yet."
            action={{
              label: "Load now",
              onClick: () => store.wakeTab(tab.id),
              icon: <Play size={13} />,
            }}
          />
        )}

        {tab.status === "sleeping" && (
          <Placeholder
            tone="sleep"
            icon={<MoonStar size={18} />}
            title="Hibernated"
            detail={`The webview process for ${hostOf(tab.url)} was destroyed and its memory returned to the OS. Position in history and the last URL were kept.`}
            action={{
              label: "Wake tab",
              onClick: () => store.wakeTab(tab.id),
              icon: <Play size={13} />,
            }}
          />
        )}

        {tab.status === "error" && (
          <Placeholder
            tone="danger"
            icon={<AlertTriangle size={18} />}
            title={`Couldn't load ${hostOf(tab.url)}`}
            detail={tab.error ?? "Unknown error."}
            action={{
              label: "Retry",
              onClick: () => store.wakeTab(tab.id),
              icon: <RefreshCw size={13} />,
            }}
          />
        )}

        {tab.status === "loading" && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="pointer-events-auto flex flex-col items-center gap-2">
              <Loader2 size={20} className="awb-spin text-muted" />
              <p className="text-[11.5px] text-faint">
                Loading {hostOf(tab.url)}…
              </p>
              {stuck && (
                <button
                  type="button"
                  onClick={() => store.history(tab.id, "reload")}
                  className="mt-1 rounded border border-line bg-surface-2 px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                >
                  Taking a while — reload
                </button>
              )}
            </div>
          </div>
        )}

        {/* Browser-only dev mode: there is no Rust side to draw the page. */}
        {!IS_TAURI && tab.mode === "native" && live && (
          <Placeholder
            icon={<ExternalLink size={18} />}
            title="Native webview unavailable in browser dev mode"
            detail={`${hostOf(tab.url)} needs a real OS webview, which only exists under \`pnpm desktop\`. The rest of the shell is fully interactive here.`}
          />
        )}
      </div>
    </div>
  );
}

function AddressStrip({ tab }: { tab: TabMeta }) {
  const store = wb();
  const [draft, setDraft] = useState(tab.url);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setDraft(tab.url);
  }, [tab.url, editing]);

  return (
    <div className="flex h-[26px] shrink-0 items-center gap-1.5 border-b border-line-soft bg-surface-1 px-2">
      <span
        className="h-[7px] w-[7px] shrink-0 rounded-full"
        style={{ backgroundColor: tab.accent }}
      />
      <form
        className="flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          setEditing(false);
          void store.navigate(tab.id, draft);
        }}
      >
        <input
          value={draft}
          spellCheck={false}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          onChange={(e) => setDraft(e.target.value)}
          className="h-[18px] w-full rounded bg-transparent px-1 font-mono text-[10.5px] text-muted outline-none focus:bg-surface-2 focus:text-ink"
        />
      </form>
      <span className="shrink-0 font-mono text-[10px] text-faint">
        {Math.round(tab.zoom * 100)}%
      </span>
      <span
        className={cx(
          "shrink-0 rounded px-1.5 py-px text-[9.5px] uppercase tracking-wide",
          tab.mode === "native"
            ? "bg-surface-3 text-faint"
            : "bg-accent-soft text-accent",
        )}
        title={
          tab.mode === "native"
            ? "Native OS child webview — not subject to X-Frame-Options"
            : "In-document iframe — only works on framing-permissive origins"
        }
      >
        {tab.mode}
      </span>
    </div>
  );
}
