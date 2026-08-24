import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BatteryLow,
  Bolt,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  Columns2,
  Contrast,
  Copy,
  Eraser,
  Expand,
  Gauge,
  Home,
  Library,
  Maximize2,
  Megaphone,
  Moon,
  MonitorSmartphone,
  Pin,
  Plus,
  RefreshCw,
  Rows2,
  Settings2,
  Sparkles,
  Square,
  Sun,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PRESETS } from "../lib/presets";
import {
  isLive,
  selectActiveTab,
  selectLiveCount,
  selectSleepingCount,
  useWorkbench,
  wb,
} from "../store/useWorkbenchStore";
import { RibbonButton, RibbonGroup, cx } from "./ui";
import type { ThemeName } from "../types";

/** The "sweep memory" glyph, aliased once so it is easy to restyle. */
const SweepIcon: LucideIcon = Eraser;

type RibbonTab = "home" | "models" | "workspace" | "memory" | "settings";

const RIBBON_TABS: Array<{ id: RibbonTab; label: string }> = [
  { id: "home", label: "Home" },
  { id: "models", label: "AI Models" },
  { id: "workspace", label: "Workspace" },
  { id: "memory", label: "Memory" },
  { id: "settings", label: "Settings" },
];

export function Ribbon({
  onOpenPrompts,
  onOpenSettings,
  onOpenPalette,
}: {
  onOpenPrompts: () => void;
  onOpenSettings: () => void;
  onOpenPalette: () => void;
}) {
  const [tab, setTab] = useState<RibbonTab>("home");
  // Actions are read non-reactively; only the values actually rendered are
  // subscribed. Previously this component took the whole store and re-rendered
  // on every memory tick.
  const store = wb();
  const active = useWorkbench(selectActiveTab);
  const liveCount = useWorkbench(selectLiveCount);
  const sleepingCount = useWorkbench(selectSleepingCount);
  const settings = useWorkbench((s) => s.settings);
  const memory = useWorkbench((s) => s.memory);

  const collapsed = settings.ribbonCollapsed;
  const hasActive = !!active;

  const quickModels = useMemo(() => PRESETS.filter((p) => p.mode === "native").slice(0, 8), []);

  const themeIcon: Record<ThemeName, LucideIcon> = {
    oled: Square,
    dark: Moon,
    light: Sun,
  };

  return (
    <header className="shrink-0 select-none border-b border-line bg-surface-1">
      {/* --- title strip + ribbon tab rail ------------------------------ */}
      <div
        className="flex h-[34px] items-center gap-1 px-2"
        // Lets the user drag the window by the empty part of the strip.
        data-tauri-drag-region
      >
        <div className="flex items-center gap-1.5 pr-2" data-tauri-drag-region>
          <BrainCircuit size={15} className="text-accent" strokeWidth={2} />
          <span className="text-[12px] font-semibold tracking-tight">AI-Workbench</span>
        </div>

        <nav className="flex items-center gap-0.5">
          {RIBBON_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                if (collapsed) store.setSetting("ribbonCollapsed", false);
                setTab(t.id);
              }}
              className={cx(
                "h-[24px] rounded px-2.5 text-[11.5px] transition-colors",
                tab === t.id && !collapsed
                  ? "bg-surface-3 text-ink"
                  : "text-muted hover:bg-surface-2 hover:text-ink",
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="flex-1" data-tauri-drag-region />

        <button
          type="button"
          onClick={onOpenPalette}
          className="hidden h-[22px] items-center gap-1.5 rounded border border-line bg-surface-2 px-2 text-[11px] text-faint hover:text-muted sm:flex"
        >
          <span>Search commands</span>
          <kbd className="rounded bg-surface-3 px-1 font-mono text-[10px]">Ctrl K</kbd>
        </button>

        <button
          type="button"
          title={collapsed ? "Expand ribbon" : "Collapse ribbon"}
          onClick={() => store.setSetting("ribbonCollapsed", !collapsed)}
          className="ml-1 grid h-6 w-6 place-items-center rounded text-muted hover:bg-surface-3 hover:text-ink"
        >
          {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>

      {/* --- command surface -------------------------------------------- */}
      {!collapsed && (
        <div className="flex h-[86px] items-stretch overflow-x-auto bg-surface-2/60">
          {tab === "home" && (
            <>
              <RibbonGroup title="Tabs">
                <RibbonButton
                  size="lg"
                  icon={Plus}
                  label="New Tab"
                  onClick={onOpenPalette}
                  title="Open the launcher (Ctrl+T)"
                />
                <RibbonButton
                  icon={Copy}
                  label="Duplicate"
                  disabled={!hasActive}
                  onClick={() =>
                    active &&
                    store.addTab({ url: active.url, title: `${active.title} (2)` })
                  }
                />
                <RibbonButton
                  icon={Pin}
                  label={active?.pinned ? "Unpin" : "Pin"}
                  active={active?.pinned}
                  disabled={!hasActive}
                  onClick={() => active && store.togglePin(active.id)}
                />
                <RibbonButton
                  icon={Trash2}
                  label="Close"
                  danger
                  disabled={!hasActive}
                  onClick={() => active && store.closeTab(active.id)}
                />
              </RibbonGroup>

              <RibbonGroup title="Navigate">
                <RibbonButton
                  icon={ArrowLeft}
                  label="Back"
                  disabled={!hasActive}
                  onClick={() => active && store.history(active.id, "back")}
                />
                <RibbonButton
                  icon={ArrowRight}
                  label="Forward"
                  disabled={!hasActive}
                  onClick={() => active && store.history(active.id, "forward")}
                />
                <RibbonButton
                  icon={RefreshCw}
                  label="Reload"
                  disabled={!hasActive}
                  onClick={() => active && store.history(active.id, "reload")}
                />
                <RibbonButton
                  icon={Home}
                  label="Home"
                  disabled={!hasActive}
                  onClick={() => active && store.navigate(active.id, active.homeUrl)}
                />
              </RibbonGroup>

              <RibbonGroup title="Prompts">
                <RibbonButton
                  size="lg"
                  icon={Library}
                  label="Templates"
                  onClick={onOpenPrompts}
                />
                <RibbonButton
                  icon={Megaphone}
                  label="Broadcast"
                  title="Send one prompt to every live tab"
                  onClick={onOpenPrompts}
                />
                <RibbonButton
                  icon={Bolt}
                  label={settings.injectAutoSend ? "Auto-send on" : "Auto-send off"}
                  active={settings.injectAutoSend}
                  onClick={() =>
                    store.setSetting("injectAutoSend", !settings.injectAutoSend)
                  }
                />
              </RibbonGroup>

              <RibbonGroup title="View">
                <RibbonButton
                  icon={Square}
                  label="Single"
                  active={settings.splitMode === "single"}
                  onClick={() => store.setSplitMode("single")}
                />
                <RibbonButton
                  icon={Columns2}
                  label="Split V"
                  active={settings.splitMode === "vertical"}
                  onClick={() => store.setSplitMode("vertical")}
                />
                <RibbonButton
                  icon={Rows2}
                  label="Split H"
                  active={settings.splitMode === "horizontal"}
                  onClick={() => store.setSplitMode("horizontal")}
                />
                <RibbonButton
                  icon={settings.zenMode ? Maximize2 : Expand}
                  label="Zen"
                  active={settings.zenMode}
                  title="Hide all chrome (F11)"
                  onClick={() => store.setSetting("zenMode", !settings.zenMode)}
                />
              </RibbonGroup>

              <RibbonGroup title="Memory">
                <RibbonButton
                  size="lg"
                  icon={SweepIcon}
                  label="Sleep Idle"
                  title={`Hibernate ${Math.max(0, liveCount - 1)} background tab(s)`}
                  onClick={() => store.sleepInactive()}
                />
                <RibbonButton
                  icon={Gauge}
                  label={`${liveCount} live`}
                  title={`${liveCount} live · ${sleepingCount} sleeping`}
                />
              </RibbonGroup>
            </>
          )}

          {tab === "models" && (
            <>
              <RibbonGroup title="Quick launch">
                {quickModels.map((p) => (
                  <RibbonButton
                    key={p.id}
                    size="lg"
                    icon={Sparkles}
                    accent={p.accent}
                    label={p.name}
                    onClick={() => store.addTab({ preset: p })}
                  />
                ))}
              </RibbonGroup>
              <RibbonGroup title="Local">
                {PRESETS.filter((p) => p.mode === "iframe").map((p) => (
                  <RibbonButton
                    key={p.id}
                    icon={MonitorSmartphone}
                    accent={p.accent}
                    label={p.name}
                    title={p.hint}
                    onClick={() => store.addTab({ preset: p })}
                  />
                ))}
              </RibbonGroup>
              <RibbonGroup title="Isolation">
                <RibbonButton
                  icon={Contrast}
                  label="2nd account"
                  title="Open the active site again in an isolated cookie partition"
                  disabled={!hasActive}
                  onClick={() =>
                    active &&
                    store.addTab({
                      url: active.homeUrl,
                      title: `${active.title} · alt`,
                      partition: `alt-${Date.now().toString(36)}`,
                    })
                  }
                />
              </RibbonGroup>
            </>
          )}

          {tab === "workspace" && (
            <>
              <RibbonGroup title="Compare">
                <RibbonButton
                  size="lg"
                  icon={Columns2}
                  label="Dual view"
                  active={settings.splitMode === "vertical"}
                  onClick={() => store.setSplitMode("vertical")}
                />
                <RibbonButton
                  icon={ArrowRight}
                  label="Send right"
                  title="Move the active tab into the second pane"
                  disabled={!hasActive}
                  onClick={() => active && store.setActive(active.id, "secondary")}
                />
              </RibbonGroup>
              <RibbonGroup title="Zoom">
                <RibbonButton
                  icon={ZoomOut}
                  label="Out"
                  disabled={!hasActive}
                  onClick={() => active && store.setZoom(active.id, active.zoom - 0.1)}
                />
                <RibbonButton
                  icon={ZoomIn}
                  label="In"
                  disabled={!hasActive}
                  onClick={() => active && store.setZoom(active.id, active.zoom + 0.1)}
                />
                <RibbonButton
                  icon={Square}
                  label={`${Math.round((active?.zoom ?? 1) * 100)}%`}
                  disabled={!hasActive}
                  onClick={() => active && store.setZoom(active.id, 1)}
                />
              </RibbonGroup>
              <RibbonGroup title="Session">
                <RibbonButton
                  icon={Trash2}
                  label="Close others"
                  danger
                  disabled={!hasActive}
                  onClick={() => active && store.closeOthers(active.id)}
                />
              </RibbonGroup>
            </>
          )}

          {tab === "memory" && (
            <>
              <RibbonGroup title="Reclaim">
                <RibbonButton
                  size="lg"
                  icon={SweepIcon}
                  label="Sleep Idle"
                  onClick={() => store.sleepInactive()}
                />
                <RibbonButton
                  size="lg"
                  icon={BatteryLow}
                  label="Sleep All"
                  title="Hibernate every tab including the visible one"
                  onClick={() => store.sleepAll()}
                />
              </RibbonGroup>
              <RibbonGroup title="Policy">
                <RibbonButton
                  icon={Gauge}
                  label={settings.autoSleepEnabled ? "Auto on" : "Auto off"}
                  active={settings.autoSleepEnabled}
                  onClick={() =>
                    store.setSetting("autoSleepEnabled", !settings.autoSleepEnabled)
                  }
                />
                <RibbonButton
                  icon={Bolt}
                  label={`${settings.autoSleepMinutes} min`}
                  title="Change in Settings"
                  onClick={onOpenSettings}
                />
                <RibbonButton
                  icon={BatteryLow}
                  label={`${settings.ramCeilingMb} MB`}
                  title="RAM ceiling — change in Settings"
                  onClick={onOpenSettings}
                />
              </RibbonGroup>
              <RibbonGroup title="Status">
                <div className="flex flex-col justify-center gap-0.5 px-2 text-[11px]">
                  <span className="text-muted">
                    <span className="text-ink">{liveCount}</span> live webview
                    {liveCount === 1 ? "" : "s"}
                  </span>
                  <span className="text-muted">
                    <span className="text-sleep">{sleepingCount}</span> hibernated
                  </span>
                  <span className="text-muted">
                    <span className="text-ink">
                      {memory ? Math.round(memory.totalMb) : "—"}
                    </span>{" "}
                    MB resident
                  </span>
                </div>
              </RibbonGroup>
            </>
          )}

          {tab === "settings" && (
            <>
              <RibbonGroup title="Theme">
                {(["oled", "dark", "light"] as ThemeName[]).map((t) => (
                  <RibbonButton
                    key={t}
                    size="lg"
                    icon={themeIcon[t]}
                    label={t === "oled" ? "OLED Black" : t === "dark" ? "Dark" : "Light"}
                    active={settings.theme === t}
                    onClick={() => store.setTheme(t)}
                  />
                ))}
              </RibbonGroup>
              <RibbonGroup title="Preferences">
                <RibbonButton
                  size="lg"
                  icon={Settings2}
                  label="All settings"
                  onClick={onOpenSettings}
                />
                <RibbonButton
                  icon={Bolt}
                  label={settings.restoreSession ? "Restore on" : "Restore off"}
                  active={settings.restoreSession}
                  onClick={() =>
                    store.setSetting("restoreSession", !settings.restoreSession)
                  }
                />
              </RibbonGroup>
            </>
          )}
        </div>
      )}
    </header>
  );
}

export { isLive };
