import { useRef, useState } from "react";
import { Columns2, MoonStar, Pin, PinOff, Plus, X } from "lucide-react";
import type { TabMeta, TabStatus } from "../types";
import { isLive, useWorkbench, wb } from "../store/useWorkbenchStore";
import { IconButton, cx } from "./ui";

/** Colour + label for each point in the memory lifecycle. */
const STATUS_STYLE: Record<
  TabStatus,
  { dot: string; label: string; pulse?: boolean }
> = {
  cold: { dot: "bg-faint", label: "Not loaded — 0 MB" },
  loading: { dot: "bg-warn", label: "Loading…", pulse: true },
  active: { dot: "bg-ok", label: "Active" },
  idle: { dot: "bg-accent", label: "Resident in background" },
  sleeping: { dot: "bg-sleep", label: "Hibernated — memory released" },
  error: { dot: "bg-danger", label: "Failed to load" },
};

function StatusDot({ tab }: { tab: TabMeta }) {
  const s = STATUS_STYLE[tab.status];
  return (
    <span
      title={s.label}
      className={cx(
        "h-[6px] w-[6px] shrink-0 rounded-full",
        s.dot,
        s.pulse && "awb-pulse",
      )}
      style={
        tab.status === "active" && tab.accent
          ? { backgroundColor: tab.accent }
          : undefined
      }
    />
  );
}

function Tab({
  tab,
  isActive,
  isSecondary,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  tab: TabMeta;
  isActive: boolean;
  isSecondary: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
}) {
  const store = wb();
  const [dragOver, setDragOver] = useState(false);

  const sleptFor = tab.sleptAt
    ? Math.max(1, Math.round((Date.now() - tab.sleptAt) / 60000))
    : null;

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => {
        onDragOver(e);
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={() => {
        setDragOver(false);
        onDrop();
      }}
      onDragEnd={() => setDragOver(false)}
      onClick={() => store.setActive(tab.id)}
      onAuxClick={(e) => {
        // Middle click closes, like every browser.
        if (e.button === 1) store.closeTab(tab.id);
      }}
      onDoubleClick={() =>
        isLive(tab) ? store.sleepTab(tab.id) : store.wakeTab(tab.id)
      }
      title={`${tab.title}\n${tab.url}\n${STATUS_STYLE[tab.status].label}${
        sleptFor ? ` (${sleptFor}m)` : ""
      }`}
      className={cx(
        "group relative flex h-[30px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md border-x border-t px-2 transition-colors",
        tab.pinned ? "w-[92px]" : "w-[168px]",
        isActive
          ? "border-line bg-surface-0 text-ink"
          : "border-transparent text-muted hover:bg-surface-2 hover:text-ink",
        isSecondary && !isActive && "border-accent/40 bg-accent-soft/40",
        dragOver && "border-l-accent",
        tab.status === "sleeping" && "opacity-65",
      )}
    >
      <StatusDot tab={tab} />

      {tab.pinned && <Pin size={10} className="shrink-0 text-faint" />}

      <span className="flex-1 truncate text-[11.5px]">{tab.title}</span>

      {tab.status === "sleeping" && (
        <MoonStar size={11} className="shrink-0 text-sleep" />
      )}

      <button
        type="button"
        aria-label={`Close ${tab.title}`}
        onClick={(e) => {
          e.stopPropagation();
          store.closeTab(tab.id);
        }}
        className={cx(
          "grid h-[15px] w-[15px] shrink-0 place-items-center rounded opacity-0 transition-opacity hover:bg-surface-3 hover:text-danger group-hover:opacity-100",
          isActive && "opacity-70",
        )}
      >
        <X size={11} />
      </button>

      {/* Active tab visually merges into the canvas below. */}
      {isActive && (
        <span className="absolute inset-x-0 -bottom-px h-px bg-surface-0" />
      )}
    </div>
  );
}

export function TabBar({ onOpenLauncher }: { onOpenLauncher: () => void }) {
  const tabs = useWorkbench((s) => s.tabs);
  const activeId = useWorkbench((s) => s.activeId);
  const secondaryId = useWorkbench((s) => s.secondaryId);
  const splitMode = useWorkbench((s) => s.settings.splitMode);
  const reorderTab = useWorkbench((s) => s.reorderTab);
  const setActive = useWorkbench((s) => s.setActive);
  const togglePin = useWorkbench((s) => s.togglePin);
  const active = tabs.find((t) => t.id === activeId);

  const dragged = useRef<string | null>(null);

  return (
    <div className="flex h-[32px] shrink-0 items-end gap-0.5 border-b border-line bg-surface-1 px-1.5">
      <div className="flex flex-1 items-end gap-0.5 overflow-x-auto pb-0">
        {tabs.map((tab) => (
          <Tab
            key={tab.id}
            tab={tab}
            isActive={tab.id === activeId}
            isSecondary={splitMode !== "single" && tab.id === secondaryId}
            onDragStart={() => {
              dragged.current = tab.id;
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragged.current) reorderTab(dragged.current, tab.id);
              dragged.current = null;
            }}
          />
        ))}

        <IconButton
          icon={Plus}
          title="New tab (Ctrl+T)"
          onClick={onOpenLauncher}
          className="mb-0.5 ml-0.5"
        />
      </div>

      <div className="flex items-center gap-0.5 pb-0.5">
        {active && (
          <>
            <IconButton
              icon={active.pinned ? PinOff : Pin}
              title={active.pinned ? "Unpin tab" : "Pin tab (never auto-sleeps)"}
              active={active.pinned}
              onClick={() => togglePin(active.id)}
            />
            <IconButton
              icon={Columns2}
              title="Show this tab in the second pane"
              active={secondaryId === active.id}
              onClick={() => setActive(active.id, "secondary")}
            />
          </>
        )}
      </div>
    </div>
  );
}
