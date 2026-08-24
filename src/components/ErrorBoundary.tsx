import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertOctagon, Copy, RotateCcw, Trash2 } from "lucide-react";
import { logWrite } from "../lib/bridge";

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
  info: string;
}

/**
 * Last line of defence for the shell UI.
 *
 * Without this, a render-time exception unmounts the whole React tree and
 * leaves a blank window — which from the outside is indistinguishable from a
 * process crash. That ambiguity is exactly what made the original bug reports
 * impossible to act on, so the boundary both *shows* the error and writes it
 * to the same log the Rust panic hook uses.
 *
 * Must stay a class component: React has no hook equivalent of
 * `componentDidCatch`.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: "" };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const stack = info.componentStack ?? "";
    this.setState({ info: stack });
    logWrite(
      "error",
      "react",
      `${error.name}: ${error.message}\n${error.stack ?? ""}\ncomponent stack:${stack}`,
    );
  }

  private reset = () => this.setState({ error: null, info: "" });

  private copy = () => {
    const { error, info } = this.state;
    const text = `AI-Workbench UI error\n${error?.name}: ${error?.message}\n\n${error?.stack ?? ""}\n\ncomponent stack:${info}`;
    void navigator.clipboard?.writeText(text).catch(() => {});
  };

  private hardReset = () => {
    // A corrupt persisted session can make the app fail on every launch. This
    // is the escape hatch that avoids reinstalling.
    try {
      localStorage.removeItem("awb.tabs.v1");
      localStorage.removeItem("awb.settings.v1");
    } catch {
      /* nothing else we can do */
    }
    location.reload();
  };

  render() {
    const { error, info } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-surface-0 px-8">
        <div className="grid h-11 w-11 place-items-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
          <AlertOctagon size={20} />
        </div>
        <div className="max-w-[560px] space-y-1 text-center">
          <p className="text-[13px] font-medium text-ink">The interface hit an error</p>
          <p className="text-[11.5px] text-faint">
            Your tabs and settings are safe. This has been written to the crash log.
          </p>
        </div>

        <pre className="max-h-[220px] w-full max-w-[620px] overflow-auto rounded border border-line bg-surface-2 p-3 text-left font-mono text-[11px] leading-relaxed text-muted">
          {error.name}: {error.message}
          {info && `\n${info.trim()}`}
        </pre>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={this.reset}
            className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[11.5px] font-medium text-white"
          >
            <RotateCcw size={13} />
            Try again
          </button>
          <button
            type="button"
            onClick={this.copy}
            className="flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[11.5px] text-muted hover:text-ink"
          >
            <Copy size={13} />
            Copy details
          </button>
          <button
            type="button"
            onClick={this.hardReset}
            className="flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[11.5px] text-danger hover:border-danger/50"
          >
            <Trash2 size={13} />
            Reset session and reload
          </button>
        </div>
      </div>
    );
  }
}

/**
 * Capture errors React cannot see: async throws, event handlers, and rejected
 * promises. These previously vanished into a console nobody can read in a
 * release build.
 */
export function installGlobalErrorCapture() {
  window.addEventListener("error", (e) => {
    // Resource load failures (img/script) surface here too and are noise.
    if (!e.error && !e.message) return;
    logWrite(
      "error",
      "window",
      `${e.message}\n  at ${e.filename}:${e.lineno}:${e.colno}\n${e.error?.stack ?? ""}`,
    );
  });

  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    const detail =
      r instanceof Error ? `${r.name}: ${r.message}\n${r.stack ?? ""}` : String(r);
    logWrite("error", "promise", `unhandled rejection: ${detail}`);
  });
}
