import { useEffect, useMemo, useRef, useState } from "react";
import {
  Columns2,
  CornerDownLeft,
  Eraser,
  Globe,
  Layers,
  MoonStar,
  Play,
  Search,
  Settings2,
  Sparkles,
} from "lucide-react";
import { PRESETS } from "../lib/presets";
import { isLive, useWorkbench, wb } from "../store/useWorkbenchStore";
import { useOverlayGuard } from "../hooks/useViewportBounds";
import { normaliseUrl } from "../lib/bridge";
import { cx } from "./ui";

interface Row {
  id: string;
  label: string;
  hint: string;
  group: string;
  accent?: string;
  icon: React.ReactNode;
  run: () => void;
}

/**
 * Ctrl+K palette. Also the "new tab" launcher — one surface for launching a
 * preset, jumping to an open tab, opening an arbitrary URL, or firing a
 * workbench command.
 */
export function CommandPalette({
  open,
  onClose,
  onOpenPrompts,
  onOpenSettings,
}: {
  open: boolean;
  onClose: () => void;
  onOpenPrompts: () => void;
  onOpenSettings: () => void;
}) {
  const store = wb();
  const tabs = useWorkbench((s) => s.tabs);
  const splitMode = useWorkbench((s) => s.settings.splitMode);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useOverlayGuard(open);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
      // Delay a frame so the input exists before we focus it.
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];

    // 1. Arbitrary URL — offered as soon as the query looks like one.
    const looksUrl = /\./.test(query) && !/\s/.test(query.trim());
    if (looksUrl) {
      const res = normaliseUrl(query);
      if ("url" in res) {
        out.push({
          id: "open-url",
          group: "Open",
          label: res.url,
          hint: "Open as a new native tab",
          icon: <Globe size={14} />,
          run: () => store.addTab({ url: res.url }),
        });
      }
    }

    // 2. Launchers.
    for (const p of PRESETS) {
      if (!p.url) continue;
      out.push({
        id: `preset-${p.id}`,
        group: "Launch",
        label: p.name,
        hint: p.hint ?? p.url,
        accent: p.accent,
        icon: <Sparkles size={14} />,
        run: () => store.addTab({ preset: p }),
      });
    }

    // 3. Open tabs.
    for (const t of tabs) {
      out.push({
        id: `tab-${t.id}`,
        group: "Switch to",
        label: t.title,
        hint: isLive(t) ? "live" : t.status === "sleeping" ? "hibernated" : "not loaded",
        accent: t.accent,
        icon: isLive(t) ? <Play size={14} /> : <MoonStar size={14} />,
        run: () => store.setActive(t.id),
      });
    }

    // 4. Commands.
    out.push(
      {
        id: "cmd-sleep",
        group: "Command",
        label: "Sleep inactive tabs",
        hint: "Free memory now",
        icon: <Eraser size={14} />,
        run: () => void store.sleepInactive(),
      },
      {
        id: "cmd-sleep-all",
        group: "Command",
        label: "Sleep all tabs",
        hint: "Hibernate everything including the visible tab",
        icon: <MoonStar size={14} />,
        run: () => void store.sleepAll(),
      },
      {
        id: "cmd-split",
        group: "Command",
        label:
          splitMode === "single"
            ? "Enable dual split view"
            : "Return to single view",
        hint: "Compare two models side by side",
        icon: <Columns2 size={14} />,
        run: () =>
          store.setSplitMode(
            splitMode === "single" ? "vertical" : "single",
          ),
      },
      {
        id: "cmd-prompts",
        group: "Command",
        label: "Prompt library",
        hint: "Inject or broadcast a template",
        icon: <Layers size={14} />,
        run: onOpenPrompts,
      },
      {
        id: "cmd-settings",
        group: "Command",
        label: "Settings",
        hint: "Memory policy, theme, injection",
        icon: <Settings2 size={14} />,
        run: onOpenSettings,
      },
    );

    const q = query.trim().toLowerCase();
    if (!q) return out;
    return out.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.hint.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q),
    );
  }, [query, tabs, splitMode, store, onOpenPrompts, onOpenSettings]);

  useEffect(() => {
    setCursor((c) => Math.min(c, Math.max(0, rows.length - 1)));
  }, [rows.length]);

  if (!open) return null;

  const commit = (row?: Row) => {
    const target = row ?? rows[cursor];
    if (!target) return;
    target.run();
    onClose();
  };

  let lastGroup = "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        className="awb-fade-in w-[560px] max-w-[92vw] overflow-hidden rounded-lg border border-line bg-surface-1 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={14} className="shrink-0 text-faint" />
          <input
            ref={inputRef}
            value={query}
            placeholder="Launch a model, switch tabs, paste a URL, or run a command…"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(rows.length - 1, c + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                commit();
              }
            }}
            className="h-[42px] flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
          />
          <kbd className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[10px] text-faint">
            Esc
          </kbd>
        </div>

        <div ref={listRef} className="max-h-[46vh] overflow-y-auto py-1">
          {rows.length === 0 && (
            <p className="px-4 py-6 text-center text-[12px] text-faint">
              Nothing matches “{query}”.
            </p>
          )}
          {rows.map((row, i) => {
            const header = row.group !== lastGroup ? row.group : null;
            lastGroup = row.group;
            return (
              <div key={row.id}>
                {header && (
                  <p className="px-3 pt-2 pb-1 text-[10px] font-medium uppercase tracking-wider text-faint">
                    {header}
                  </p>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => commit(row)}
                  className={cx(
                    "flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition-colors",
                    i === cursor ? "bg-accent-soft" : "hover:bg-surface-2",
                  )}
                >
                  <span
                    className="shrink-0"
                    style={{ color: row.accent ?? "var(--awb-muted)" }}
                  >
                    {row.icon}
                  </span>
                  <span className="flex-1 truncate text-[12.5px] text-ink">
                    {row.label}
                  </span>
                  <span className="shrink-0 truncate text-[10.5px] text-faint">
                    {row.hint}
                  </span>
                  {i === cursor && (
                    <CornerDownLeft size={12} className="shrink-0 text-faint" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
