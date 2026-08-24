import { useCallback, useEffect, useState } from "react";
import {
  AlertOctagon,
  Copy,
  FileText,
  FolderOpen,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  clearReports,
  listReports,
  logsPath,
  readReport,
  type ReportSummary,
} from "../lib/bridge";
import { useWorkbench } from "../store/useWorkbenchStore";
import { cx } from "./ui";

const fmtSize = (b: number) =>
  b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`;

const fmtWhen = (ms: number) => {
  if (!ms) return "unknown";
  const d = new Date(ms);
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return d.toLocaleString();
};

/**
 * Crash and diagnostics browser.
 *
 * The point of this panel is to turn "it crashed" into something reportable:
 * one click to copy a full report with panic message, location and backtrace.
 */
export function CrashReports() {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [dir, setDir] = useState("");
  const [loading, setLoading] = useState(false);
  const toast = useWorkbench((s) => s.toast);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [rs, p] = await Promise.all([listReports(), logsPath()]);
      setReports(rs);
      setDir(p ?? "");
    } catch (e) {
      toast(`Could not read logs: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const open = async (name: string) => {
    setSelected(name);
    try {
      setBody((await readReport(name)) ?? "");
    } catch (e) {
      setBody(`Failed to read ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const crashes = reports.filter((r) => r.kind === "crash");

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span
          className={cx(
            "flex items-center gap-1.5 rounded px-2 py-1 text-[11.5px]",
            crashes.length
              ? "bg-danger/10 text-danger"
              : "bg-surface-2 text-muted",
          )}
        >
          <AlertOctagon size={12} />
          {crashes.length
            ? `${crashes.length} crash report${crashes.length === 1 ? "" : "s"}`
            : "No crashes recorded"}
        </span>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => void refresh()}
          className="flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-muted hover:text-ink"
        >
          <RefreshCw size={11} className={loading ? "awb-spin" : undefined} />
          Refresh
        </button>
        <button
          type="button"
          title={dir || "log folder"}
          onClick={() => {
            if (dir) {
              void navigator.clipboard?.writeText(dir).catch(() => {});
              toast("Log folder path copied to clipboard.", "ok");
            }
          }}
          className="flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-muted hover:text-ink"
        >
          <FolderOpen size={11} />
          Copy path
        </button>
        <button
          type="button"
          onClick={async () => {
            const n = await clearReports();
            setSelected(null);
            setBody("");
            await refresh();
            toast(`Removed ${n} old log file${n === 1 ? "" : "s"}.`, "ok");
          }}
          className="flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-muted hover:text-danger"
        >
          <Trash2 size={11} />
          Clear
        </button>
      </div>

      <div className="max-h-[150px] overflow-y-auto rounded border border-line-soft">
        {reports.length === 0 && (
          <p className="px-3 py-4 text-center text-[11.5px] text-faint">
            Nothing logged yet. Session logs appear here as you use the app.
          </p>
        )}
        {reports.map((r) => (
          <button
            key={r.name}
            type="button"
            onClick={() => void open(r.name)}
            className={cx(
              "flex w-full items-center gap-2 border-b border-line-soft px-2.5 py-1.5 text-left last:border-b-0",
              selected === r.name ? "bg-accent-soft" : "hover:bg-surface-2",
            )}
          >
            {r.kind === "crash" ? (
              <AlertOctagon size={12} className="shrink-0 text-danger" />
            ) : (
              <FileText size={12} className="shrink-0 text-faint" />
            )}
            <span className="flex-1 truncate font-mono text-[11px] text-ink">{r.name}</span>
            <span className="shrink-0 text-[10px] text-faint">{fmtSize(r.sizeBytes)}</span>
            <span className="w-[64px] shrink-0 text-right text-[10px] text-faint">
              {fmtWhen(r.modifiedMs)}
            </span>
          </button>
        ))}
      </div>

      {selected && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex-1 truncate font-mono text-[10.5px] text-faint">{selected}</span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(body).catch(() => {});
                toast("Report copied — paste it into a bug report.", "ok");
              }}
              className="flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] text-muted hover:text-ink"
            >
              <Copy size={11} />
              Copy report
            </button>
          </div>
          <pre className="max-h-[220px] overflow-auto rounded border border-line bg-surface-2 p-2.5 font-mono text-[10.5px] leading-relaxed text-muted">
            {body || "(empty)"}
          </pre>
        </div>
      )}
    </div>
  );
}
