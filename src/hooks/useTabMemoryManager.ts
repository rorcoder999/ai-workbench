import { useEffect, useRef } from "react";
import { useWorkbench, isLive } from "../store/useWorkbenchStore";
import { memorySnapshot, trimWorkingSet } from "../lib/bridge";

/** How often the reaper runs. Cheap: one IPC call + an O(n) scan over tabs. */
const TICK_MS = 4000;

/**
 * Grace period after a tab becomes live before it is eligible for any
 * automatic hibernation. Without this, a tab opened into the background pane
 * can be reaped before it has finished loading.
 */
const GRACE_MS = 20_000;

export interface MemoryManagerReport {
  /** Tabs hibernated on the most recent tick, by rule. */
  lastAction: string | null;
}

/**
 * Automatic tab hibernation.
 *
 * Three independent rules, evaluated in order of severity. Each returns the
 * set of tabs to hibernate; the first rule that fires ends the tick, so we
 * never free more than necessary in a single pass.
 *
 *   1. LRU cap      — more live webviews than `maxLiveTabs`.
 *   2. RAM pressure — process-tree RSS above `ramCeilingMb`.
 *   3. Idle timeout — a tab has been off-screen longer than `autoSleepMinutes`.
 *
 * Exemptions: the visible tab(s), pinned tabs (when `keepPinnedAwake`), and
 * any tab explicitly marked `neverSleep`.
 */
export function useTabMemoryManager(): MemoryManagerReport {
  const report = useRef<MemoryManagerReport>({ lastAction: null });
  // Guards against a slow tick overlapping the next one.
  const running = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const tick = async () => {
      if (running.current || cancelled) return;
      running.current = true;
      try {
        const store = useWorkbench.getState();
        const { tabs, activeId, secondaryId, settings } = store;

        // 1. Refresh the RAM read-out regardless of whether we act on it;
        //    the status bar shows it live.
        const snap = await memorySnapshot();
        if (cancelled) return;
        if (snap) store.setMemory({ ...snap, liveWebviews: tabs.filter(isLive).length });

        const now = Date.now();
        const onScreen = new Set(
          [activeId, settings.splitMode !== "single" ? secondaryId : null].filter(
            Boolean,
          ) as string[],
        );

        const eligible = tabs
          .filter(
            (t) =>
              isLive(t) &&
              !onScreen.has(t.id) &&
              !t.neverSleep &&
              !(settings.keepPinnedAwake && t.pinned) &&
              now - t.lastActiveAt > GRACE_MS,
          )
          // Least-recently-active first: the cheapest thing to lose.
          .sort((a, b) => a.lastActiveAt - b.lastActiveAt);

        if (!eligible.length) {
          report.current.lastAction = null;
          return;
        }

        // --- Rule 1: hard cap on live webviews --------------------------
        if (settings.maxLiveTabs > 0) {
          const liveCount = tabs.filter(isLive).length;
          const excess = liveCount - settings.maxLiveTabs;
          if (excess > 0) {
            const victims = eligible.slice(0, excess);
            for (const v of victims) {
              await store.sleepTab(v.id, `over the ${settings.maxLiveTabs}-tab live cap`);
            }
            await trimWorkingSet();
            report.current.lastAction = `lru-cap:${victims.length}`;
            return;
          }
        }

        // --- Rule 2: RAM ceiling ----------------------------------------
        if (settings.sleepOnRamPressure && snap && snap.totalMb > settings.ramCeilingMb) {
          // Free one tab per tick and re-measure. Freeing in bulk overshoots,
          // because RSS lags process teardown by a second or two.
          const victim = eligible[0]!;
          await store.sleepTab(
            victim.id,
            `RAM ${Math.round(snap.totalMb)} MB over the ${settings.ramCeilingMb} MB ceiling`,
          );
          await trimWorkingSet();
          report.current.lastAction = "ram-pressure:1";
          return;
        }

        // --- Rule 3: idle timeout ---------------------------------------
        if (settings.autoSleepEnabled) {
          const cutoff = settings.autoSleepMinutes * 60_000;
          const stale = eligible.filter((t) => now - t.lastActiveAt > cutoff);
          for (const t of stale) {
            await store.sleepTab(t.id, `idle for ${settings.autoSleepMinutes} min`);
          }
          if (stale.length) {
            await trimWorkingSet();
            report.current.lastAction = `idle-timeout:${stale.length}`;
            return;
          }
        }

        report.current.lastAction = null;
      } catch {
        // Never let a failed tick kill the interval — the manager must keep
        // running for the lifetime of the app.
      } finally {
        running.current = false;
      }
    };

    const handle = window.setInterval(tick, TICK_MS);
    void tick();

    // The OS may suspend the whole app; on resume, re-evaluate immediately
    // rather than waiting out a full interval.
    const onVisible = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(handle);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return report.current;
}
