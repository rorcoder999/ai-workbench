import { useCallback, useEffect, useMemo, useState } from "react";
import { Ribbon } from "./components/Ribbon";
import { TabBar } from "./components/TabBar";
import { SplitView } from "./components/SplitView";
import { StatusBar } from "./components/StatusBar";
import { CommandPalette } from "./components/CommandPalette";
import { PromptLibrary } from "./components/PromptLibrary";
import { SettingsPanel } from "./components/SettingsPanel";
import { NewTabPage } from "./components/NewTabPage";
import { Toasts } from "./components/Toasts";
import { useWorkbench } from "./store/useWorkbenchStore";
import { logWrite, startupUrls } from "./lib/bridge";
import { useTabMemoryManager } from "./hooks/useTabMemoryManager";
import {
  useHotkeys,
  usePersistOnExit,
  useWebviewEvents,
} from "./hooks/useAppWiring";

export default function App() {
  const hydrate = useWorkbench((s) => s.hydrate);
  const hydrated = useWorkbench((s) => s.hydrated);
  const tabs = useWorkbench((s) => s.tabs);
  const settings = useWorkbench((s) => s.settings);
  const syncLayout = useWorkbench((s) => s.syncLayout);

  const [palette, setPalette] = useState(false);
  const [prompts, setPrompts] = useState(false);
  const [config, setConfig] = useState(false);

  // Restore session metadata once, before anything renders tabs.
  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Open anything passed as `--open <url>`, once hydration has settled so the
  // CLI tabs land on top of the restored session rather than racing it.
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    void startupUrls().then((urls) => {
      if (cancelled || !urls.length) return;
      logWrite("info", "cli", `opening ${urls.length} url(s) from command line`);
      const store = useWorkbench.getState();
      urls.forEach((url, i) => store.addTab({ url, activate: i === 0 }));
    });
    return () => {
      cancelled = true;
    };
  }, [hydrated]);

  // Background hibernation + RAM telemetry.
  useTabMemoryManager();
  // Native webview lifecycle -> tab status.
  useWebviewEvents();
  // Periodic + on-exit session flush.
  usePersistOnExit();

  const hotkeys = useMemo(
    () => ({
      openPalette: () => setPalette(true),
      openPrompts: () => setPrompts(true),
      openSettings: () => setConfig(true),
      newTab: () => setPalette(true),
    }),
    [],
  );
  useHotkeys(hotkeys);

  // Chrome visibility changes resize the canvas, which moves the native
  // webviews. Re-sync after the layout settles.
  useEffect(() => {
    const h = window.setTimeout(() => void syncLayout(), 60);
    return () => window.clearTimeout(h);
  }, [settings.ribbonCollapsed, settings.zenMode, settings.splitMode, syncLayout]);

  const closePalette = useCallback(() => setPalette(false), []);

  if (!hydrated) {
    return <div className="h-full bg-surface-0" />;
  }

  const zen = settings.zenMode;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-surface-0">
      {!zen && (
        <>
          <Ribbon
            onOpenPrompts={() => setPrompts(true)}
            onOpenSettings={() => setConfig(true)}
            onOpenPalette={() => setPalette(true)}
          />
          <TabBar onOpenLauncher={() => setPalette(true)} />
        </>
      )}

      {tabs.length === 0 ? (
        <main className="min-h-0 flex-1">
          <NewTabPage />
        </main>
      ) : (
        <SplitView />
      )}

      {!zen && <StatusBar />}

      <CommandPalette
        open={palette}
        onClose={closePalette}
        onOpenPrompts={() => setPrompts(true)}
        onOpenSettings={() => setConfig(true)}
      />
      <PromptLibrary open={prompts} onClose={() => setPrompts(false)} />
      <SettingsPanel open={config} onClose={() => setConfig(false)} />
      <Toasts />
    </div>
  );
}
