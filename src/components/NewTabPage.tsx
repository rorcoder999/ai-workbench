import { useState } from "react";
import { ArrowRight, BrainCircuit, Command } from "lucide-react";
import { PRESETS } from "../lib/presets";
import { useWorkbench } from "../store/useWorkbenchStore";
import { cx } from "./ui";

/** Shown when the workspace is empty. Doubles as the first-run launcher. */
export function NewTabPage() {
  const addTab = useWorkbench((s) => s.addTab);
  const [url, setUrl] = useState("");

  return (
    <div className="flex h-full flex-col items-center justify-center gap-7 overflow-y-auto bg-surface-0 px-6 py-10">
      <div className="flex flex-col items-center gap-2">
        <BrainCircuit size={30} className="text-accent" strokeWidth={1.6} />
        <h1 className="text-[17px] font-semibold tracking-tight">AI-Workbench</h1>
        <p className="max-w-[440px] text-center text-[11.5px] leading-relaxed text-faint">
          Every service below opens in its own OS webview and stays out of memory
          until you click it. Idle tabs hibernate automatically.
        </p>
      </div>

      <div className="grid w-full max-w-[620px] grid-cols-2 gap-2 sm:grid-cols-4">
        {PRESETS.filter((p) => p.url).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => addTab({ preset: p })}
            className={cx(
              "group flex flex-col items-start gap-1 rounded-lg border border-line bg-surface-1 px-3 py-2.5 text-left transition-colors",
              "hover:border-accent/60 hover:bg-surface-2",
            )}
          >
            <span
              className="h-[7px] w-[7px] rounded-full"
              style={{ backgroundColor: p.accent }}
            />
            <span className="text-[12px] font-medium text-ink">{p.name}</span>
            <span className="truncate text-[10px] text-faint">
              {p.hint ?? new URL(p.url).hostname.replace(/^www\./, "")}
            </span>
          </button>
        ))}
      </div>

      <form
        className="flex w-full max-w-[440px] items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!url.trim()) return;
          addTab({ url });
          setUrl("");
        }}
      >
        <input
          value={url}
          placeholder="Or paste any URL — local Ollama UI, self-hosted app…"
          onChange={(e) => setUrl(e.target.value)}
          className="h-[32px] flex-1 rounded-md border border-line bg-surface-1 px-3 text-[12px] text-ink outline-none focus:border-accent"
        />
        <button
          type="submit"
          className="grid h-[32px] w-[32px] shrink-0 place-items-center rounded-md bg-accent text-white"
        >
          <ArrowRight size={15} />
        </button>
      </form>

      <p className="flex items-center gap-1.5 text-[10.5px] text-faint">
        <Command size={11} />
        Ctrl+K launcher · Ctrl+Shift+S reclaim memory · F11 zen mode
      </p>
    </div>
  );
}
