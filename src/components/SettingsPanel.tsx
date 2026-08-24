import { Moon, Square, Sun, X } from "lucide-react";
import { useWorkbench, wb } from "../store/useWorkbenchStore";
import { useOverlayGuard } from "../hooks/useViewportBounds";
import { CrashReports } from "./CrashReports";
import { Divider, NumberField, Toggle, cx } from "./ui";
import type { ThemeName } from "../types";

const THEMES: Array<{ id: ThemeName; label: string; icon: typeof Sun; hint: string }> = [
  { id: "oled", label: "OLED Black", icon: Square, hint: "True #000 — unlit pixels" },
  { id: "dark", label: "Dark", icon: Moon, hint: "Soft charcoal" },
  { id: "light", label: "Light", icon: Sun, hint: "High ambient light" },
];

export function SettingsPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const store = wb();
  const memory = useWorkbench((st) => st.memory);
  const s = useWorkbench((st) => st.settings);

  useOverlayGuard(open);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        className="awb-fade-in flex max-h-[86vh] w-[520px] max-w-[94vw] flex-col overflow-hidden rounded-lg border border-line bg-surface-1 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="flex h-[42px] shrink-0 items-center justify-between border-b border-line px-4">
          <span className="text-[13px] font-medium">Settings</span>
          <button
            type="button"
            onClick={onClose}
            className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-surface-3 hover:text-ink"
          >
            <X size={14} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          <Section title="Appearance">
            <div className="grid grid-cols-3 gap-2 py-1">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => store.setTheme(t.id)}
                  className={cx(
                    "flex flex-col items-center gap-1 rounded-md border px-2 py-2.5 transition-colors",
                    s.theme === t.id
                      ? "border-accent bg-accent-soft"
                      : "border-line hover:bg-surface-2",
                  )}
                >
                  <t.icon size={16} className="text-muted" />
                  <span className="text-[11.5px] text-ink">{t.label}</span>
                  <span className="text-[10px] text-faint">{t.hint}</span>
                </button>
              ))}
            </div>
            <div className="flex items-start justify-between gap-4 py-2">
              <span className="flex flex-col">
                <span className="text-[12.5px] text-ink">Interface scale</span>
                <span className="text-[11px] text-faint">
                  Scales the ribbon, tabs and panels. Embedded pages have their
                  own per-tab zoom.
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {[0.8, 0.9, 1, 1.15, 1.3, 1.5].map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => store.setSetting("uiScale", z)}
                    className={cx(
                      "h-[24px] rounded border px-1.5 text-[11px] transition-colors",
                      Math.abs((s.uiScale ?? 1) - z) < 0.001
                        ? "border-accent bg-accent-soft text-ink"
                        : "border-line text-muted hover:text-ink",
                    )}
                  >
                    {Math.round(z * 100)}%
                  </button>
                ))}
              </span>
            </div>
            <Toggle
              label="Zen mode"
              hint="Hide the ribbon, tab bar and status bar (F11)"
              checked={s.zenMode}
              onChange={(v) => store.setSetting("zenMode", v)}
            />
            <Toggle
              label="Start with the ribbon collapsed"
              checked={s.ribbonCollapsed}
              onChange={(v) => store.setSetting("ribbonCollapsed", v)}
            />
          </Section>

          <Divider />

          <Section title="Memory policy">
            <Toggle
              label="Auto-hibernate idle tabs"
              hint="Destroys the webview process; metadata and URL are kept."
              checked={s.autoSleepEnabled}
              onChange={(v) => store.setSetting("autoSleepEnabled", v)}
            />
            <NumberField
              label="Idle timeout"
              hint="Minutes off-screen before a tab hibernates"
              value={s.autoSleepMinutes}
              min={1}
              max={240}
              suffix="min"
              onChange={(v) => store.setSetting("autoSleepMinutes", v)}
            />
            <NumberField
              label="Live webview cap"
              hint="Least-recently-used tabs are hibernated above this. 0 disables."
              value={s.maxLiveTabs}
              min={0}
              max={24}
              suffix="tabs"
              onChange={(v) => store.setSetting("maxLiveTabs", v)}
            />
            <Toggle
              label="Hibernate under RAM pressure"
              hint="Sleep one tab per check while above the ceiling."
              checked={s.sleepOnRamPressure}
              onChange={(v) => store.setSetting("sleepOnRamPressure", v)}
            />
            <NumberField
              label="RAM ceiling"
              hint="Summed working set across all processes. The WebView2 runtime alone takes ~380 MB before any tab opens, so keep this well above that."
              value={s.ramCeilingMb}
              min={900}
              max={16000}
              step={50}
              suffix="MB"
              onChange={(v) => store.setSetting("ramCeilingMb", v)}
            />
            <Toggle
              label="Pinned tabs never sleep"
              checked={s.keepPinnedAwake}
              onChange={(v) => store.setSetting("keepPinnedAwake", v)}
            />
          </Section>

          <Divider />

          <Section title="Prompt injection">
            <Toggle
              label="Append instead of replace"
              hint="Keeps whatever is already in the composer."
              checked={s.injectAppend}
              onChange={(v) => store.setSetting("injectAppend", v)}
            />
            <Toggle
              label="Press send automatically"
              hint="Clicks the site's send button after injecting."
              checked={s.injectAutoSend}
              onChange={(v) => store.setSetting("injectAutoSend", v)}
            />
          </Section>

          <Divider />

          <Section title="Diagnostics">
            <p className="pb-2 text-[11px] leading-relaxed text-faint">
              Panics, UI errors and unhandled rejections are written to disk
              with a backtrace. If the app dies, reopen it and copy the newest
              crash report from here.
            </p>
            <CrashReports />
          </Section>

          <Divider />

          <Section title="Session">
            <Toggle
              label="Restore tabs on launch"
              hint="Tabs come back unloaded (0 MB) until you click them."
              checked={s.restoreSession}
              onChange={(v) => store.setSetting("restoreSession", v)}
            />
            <div className="flex items-center justify-between py-2">
              <span className="flex flex-col">
                <span className="text-[12.5px] text-ink">Reset workspace</span>
                <span className="text-[11px] text-faint">
                  Closes every tab and clears saved session state.
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  void store.sleepAll().then(() => {
                    for (const t of [...wb().tabs]) store.closeTab(t.id);
                  });
                }}
                className="rounded border border-line px-2.5 py-1 text-[11.5px] text-danger hover:border-danger/50"
              >
                Reset
              </button>
            </div>
          </Section>
        </div>

        <footer className="flex h-[38px] shrink-0 items-center justify-between border-t border-line px-4 text-[10.5px] text-faint">
          <span>
            {memory
              ? `${Math.round(memory.totalMb)} MB across ${memory.processCount} processes`
              : "Memory telemetry unavailable"}
          </span>
          <span>AI-Workbench 0.1.0 · Tauri v2</span>
        </footer>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-wider text-faint">
        {title}
      </h3>
      {children}
    </section>
  );
}
