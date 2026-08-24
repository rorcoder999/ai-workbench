import { useCallback, useRef, useState } from "react";
import {
  selectActiveTab,
  selectSecondaryTab,
  useWorkbench,
} from "../store/useWorkbenchStore";
import { TabContent } from "./TabContent";
import { cx } from "./ui";

/**
 * Single / dual pane canvas.
 *
 * The splitter is a plain drag handle that writes a flex-basis percentage.
 * Every drag frame changes the panes' geometry, which the ResizeObserver in
 * `useViewportBounds` picks up and forwards to Rust — so the native webviews
 * track the split live.
 */
export function SplitView() {
  const splitMode = useWorkbench((s) => s.settings.splitMode);
  const primary = useWorkbench(selectActiveTab);
  const secondary = useWorkbench(selectSecondaryTab);
  const [ratio, setRatio] = useState(0.5);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  const vertical = splitMode === "vertical";
  const split = splitMode !== "single";

  const onMove = useCallback(
    (e: PointerEvent) => {
      if (!dragging.current || !containerRef.current) return;
      const r = containerRef.current.getBoundingClientRect();
      const next = vertical
        ? (e.clientX - r.left) / r.width
        : (e.clientY - r.top) / r.height;
      setRatio(Math.min(0.85, Math.max(0.15, next)));
    },
    [vertical],
  );

  const endDrag = useCallback(() => {
    dragging.current = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", endDrag);
  }, [onMove]);

  const startDrag = () => {
    dragging.current = true;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", endDrag);
  };

  if (!split) {
    return (
      <main className="min-h-0 flex-1">
        <TabContent tab={primary} pane="primary" />
      </main>
    );
  }

  return (
    <main
      ref={containerRef}
      className={cx("flex min-h-0 flex-1", vertical ? "flex-row" : "flex-col")}
    >
      <div style={{ flexBasis: `${ratio * 100}%` }} className="min-h-0 min-w-0 flex-shrink">
        <TabContent tab={primary} pane="primary" />
      </div>

      <div
        onPointerDown={startDrag}
        className={cx(
          "shrink-0 bg-line transition-colors hover:bg-accent",
          vertical ? "w-[3px] cursor-col-resize" : "h-[3px] cursor-row-resize",
        )}
      />

      <div className="min-h-0 min-w-0 flex-1">
        <TabContent tab={secondary} pane="secondary" />
      </div>
    </main>
  );
}
