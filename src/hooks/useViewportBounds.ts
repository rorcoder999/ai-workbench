import { useEffect, useRef } from "react";
import { useWorkbench } from "../store/useWorkbenchStore";
import type { Pane } from "../types";

/**
 * Measure a DOM rectangle and publish it as the placement target for a
 * native child webview.
 *
 * The reserved <div> is a hole in our layout: it renders nothing, but its
 * geometry tells Rust exactly where to put the OS webview so it *looks*
 * embedded. Any layout change — ribbon collapse, window resize, split
 * toggle, DPI change — flows through here.
 *
 * Measurements are in CSS pixels, which map 1:1 to Tauri's LogicalPosition /
 * LogicalSize, so this stays correct across display scale factors.
 */
export function useViewportBounds(pane: Pane, enabled: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const setBounds = useWorkbench((s) => s.setBounds);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) {
      setBounds(pane, null);
      return;
    }
    const el = ref.current;
    if (!el) return;

    // Coalesce bursts of resize callbacks into one measurement per frame.
    const measure = () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(() => {
        raf.current = null;
        const node = ref.current;
        if (!node) return;
        const r = node.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) {
          setBounds(pane, null);
          return;
        }
        setBounds(pane, {
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        });
      });
    };

    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    // Catches window *moves* between monitors with different scale factors.
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener("change", measure);

    measure();

    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      mq.removeEventListener("change", measure);
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      setBounds(pane, null);
    };
  }, [pane, enabled, setBounds]);

  return ref;
}

/**
 * Park every native webview while an overlay (modal, dropdown, palette) is
 * open. Native webviews are composited *above* the HTML document, so without
 * this any dialog would be drawn underneath the embedded page.
 */
export function useOverlayGuard(active: boolean) {
  const push = useWorkbench((s) => s.pushOverlay);
  const pop = useWorkbench((s) => s.popOverlay);

  useEffect(() => {
    if (!active) return;
    push();
    return () => pop();
  }, [active, push, pop]);
}
