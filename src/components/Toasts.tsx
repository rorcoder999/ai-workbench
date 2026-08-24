import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useWorkbench } from "../store/useWorkbenchStore";
import { cx } from "./ui";

const TONE = {
  info: { icon: Info, cls: "text-muted" },
  ok: { icon: CheckCircle2, cls: "text-ok" },
  warn: { icon: AlertTriangle, cls: "text-warn" },
  error: { icon: XCircle, cls: "text-danger" },
} as const;

/**
 * Toasts are rendered above the native webview layer by keeping them inside
 * the shell's own document *and* out of the measured viewport rectangle:
 * they sit in the bottom-right gutter, overlapping the status bar rather
 * than the embedded page. Anything that must cover the page uses
 * `useOverlayGuard` instead.
 */
export function Toasts() {
  const toasts = useWorkbench((s) => s.toasts);
  const dismiss = useWorkbench((s) => s.dismissToast);

  if (!toasts.length) return null;

  return (
    <div className="pointer-events-none fixed bottom-7 right-3 z-[60] flex w-[300px] flex-col gap-1.5">
      {toasts.map((t) => {
        const { icon: Icon, cls } = TONE[t.tone];
        return (
          <div
            key={t.id}
            className="awb-fade-in pointer-events-auto flex items-start gap-2 rounded-md border border-line bg-surface-2 px-2.5 py-2 shadow-xl"
          >
            <Icon size={13} className={cx("mt-px shrink-0", cls)} />
            <span className="flex-1 text-[11.5px] leading-snug text-ink">
              {t.text}
            </span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="shrink-0 text-faint hover:text-ink"
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
