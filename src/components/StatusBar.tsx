import { Cpu, Eraser, MemoryStick, MoonStar, Radio, Square, Sun, Moon } from "lucide-react";
import {
  selectLiveCount,
  selectSleepingCount,
  useWorkbench,
} from "../store/useWorkbenchStore";
import { cx } from "./ui";
import type { ThemeName } from "../types";

const THEME_CYCLE: ThemeName[] = ["oled", "dark", "light"];

export function StatusBar() {
  const memory = useWorkbench((s) => s.memory);
  const tabs = useWorkbench((s) => s.tabs);
  const live = useWorkbench(selectLiveCount);
  const sleeping = useWorkbench(selectSleepingCount);
  const settings = useWorkbench((s) => s.settings);
  const sleepInactive = useWorkbench((s) => s.sleepInactive);
  const setTheme = useWorkbench((s) => s.setTheme);

  const total = memory?.totalMb ?? 0;
  const pct = settings.ramCeilingMb
    ? Math.min(1, total / settings.ramCeilingMb)
    : 0;
  const overCeiling = total > settings.ramCeilingMb;

  const ThemeIcon =
    settings.theme === "oled" ? Square : settings.theme === "dark" ? Moon : Sun;

  return (
    <footer className="flex h-[22px] shrink-0 items-center gap-3 border-t border-line bg-surface-1 px-2 text-[10.5px] text-muted">
      {/* RAM gauge ---------------------------------------------------- */}
      <div className="flex items-center gap-1.5" title="Resident memory across the shell process and every webview child process">
        <MemoryStick size={11} className={overCeiling ? "text-danger" : "text-faint"} />
        <span className={cx("font-mono tabular-nums", overCeiling && "text-danger")}>
          {memory ? `${Math.round(total)} MB` : "— MB"}
        </span>
        <span className="relative h-[4px] w-[64px] overflow-hidden rounded-full bg-surface-3">
          <span
            className={cx(
              "absolute inset-y-0 left-0 rounded-full transition-all duration-500",
              overCeiling ? "bg-danger" : pct > 0.75 ? "bg-warn" : "bg-ok",
            )}
            style={{ width: `${pct * 100}%` }}
          />
        </span>
        <span className="text-faint">/ {settings.ramCeilingMb}</span>
      </div>

      <span className="text-line">|</span>

      <div className="flex items-center gap-1" title="Shell process (React + WebView host)">
        <Cpu size={11} className="text-faint" />
        <span className="font-mono tabular-nums">
          {memory ? `${Math.round(memory.shellMb)} MB shell` : "—"}
        </span>
      </div>

      <span className="text-line">|</span>

      <div className="flex items-center gap-1" title="Live webview processes">
        <Radio size={11} className="text-ok" />
        <span>{live} live</span>
      </div>

      <div className="flex items-center gap-1" title="Hibernated tabs — metadata only">
        <MoonStar size={11} className="text-sleep" />
        <span>{sleeping} asleep</span>
      </div>

      <span className="text-faint">{tabs.length} total</span>

      <div className="flex-1" />

      {settings.autoSleepEnabled && (
        <span className="text-faint">
          auto-sleep {settings.autoSleepMinutes}m · cap {settings.maxLiveTabs}
        </span>
      )}

      <button
        type="button"
        onClick={() => sleepInactive()}
        title="Hibernate background tabs now (Ctrl+Shift+S)"
        className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-3 hover:text-ink"
      >
        <Eraser size={11} />
        Reclaim
      </button>

      <button
        type="button"
        title={`Theme: ${settings.theme} — click to cycle`}
        onClick={() =>
          setTheme(
            THEME_CYCLE[(THEME_CYCLE.indexOf(settings.theme) + 1) % THEME_CYCLE.length]!,
          )
        }
        className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-3 hover:text-ink"
      >
        <ThemeIcon size={11} />
        {settings.theme}
      </button>
    </footer>
  );
}
