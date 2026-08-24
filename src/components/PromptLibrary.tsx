import { useEffect, useMemo, useState } from "react";
import { Megaphone, Plus, Send, Trash2, X } from "lucide-react";
import { renderTemplate } from "../lib/presets";
import { isLive, useWorkbench, wb } from "../store/useWorkbenchStore";
import { useOverlayGuard } from "../hooks/useViewportBounds";
import { cx } from "./ui";
import type { PromptTemplate } from "../types";

/**
 * Prompt template library.
 *
 * Injection targets the active tab by default; "Broadcast" fans the same
 * rendered prompt out to every live native tab, which is the fastest way to
 * compare how several models answer one question.
 */
export function PromptLibrary({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const store = wb();
  const templates = useWorkbench((st) => st.templates);
  const tabs = useWorkbench((st) => st.tabs);
  const settings = useWorkbench((st) => st.settings);
  const activeId = useWorkbench((st) => st.activeId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [freeform, setFreeform] = useState("");
  const [editing, setEditing] = useState<PromptTemplate | null>(null);

  useOverlayGuard(open);

  const selected = templates.find((t) => t.id === selectedId) ?? null;

  useEffect(() => {
    if (open && !selectedId && templates[0]) {
      setSelectedId(templates[0].id);
    }
  }, [open, selectedId, templates]);

  const rendered = useMemo(() => {
    if (editing) return editing.body;
    if (!selected) return freeform;
    return renderTemplate(selected.body, values);
  }, [selected, values, freeform, editing]);

  const liveTargets = tabs.filter((t) => isLive(t) && t.mode === "native");

  if (!open) return null;

  const categories = [...new Set(templates.map((t) => t.category))];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-[2px]"
      onMouseDown={onClose}
    >
      <div
        className="awb-fade-in flex h-[560px] max-h-[88vh] w-[880px] max-w-[94vw] overflow-hidden rounded-lg border border-line bg-surface-1 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* --- list ------------------------------------------------------ */}
        <aside className="flex w-[236px] shrink-0 flex-col border-r border-line bg-surface-2/50">
          <header className="flex h-[40px] shrink-0 items-center justify-between border-b border-line px-3">
            <span className="text-[12px] font-medium">Templates</span>
            <button
              type="button"
              title="New template"
              onClick={() => {
                const tpl: PromptTemplate = {
                  id: `tpl-${Date.now().toString(36)}`,
                  title: "Untitled",
                  body: "",
                  category: "Custom",
                  vars: [],
                };
                setEditing(tpl);
                setSelectedId(null);
              }}
              className="grid h-5 w-5 place-items-center rounded text-muted hover:bg-surface-3 hover:text-ink"
            >
              <Plus size={13} />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto py-1">
            {categories.map((cat) => (
              <div key={cat}>
                <p className="px-3 pt-2 pb-1 text-[10px] font-medium uppercase tracking-wider text-faint">
                  {cat}
                </p>
                {templates
                  .filter((t) => t.category === cat)
                  .map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setEditing(null);
                        setSelectedId(t.id);
                        setValues({});
                      }}
                      className={cx(
                        "group flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors",
                        selectedId === t.id
                          ? "bg-accent-soft text-ink"
                          : "text-muted hover:bg-surface-2 hover:text-ink",
                      )}
                    >
                      <span className="flex-1 truncate">{t.title}</span>
                      <span
                        role="button"
                        tabIndex={-1}
                        title="Delete"
                        onClick={(e) => {
                          e.stopPropagation();
                          store.deleteTemplate(t.id);
                          if (selectedId === t.id) setSelectedId(null);
                        }}
                        className="opacity-0 transition-opacity hover:text-danger group-hover:opacity-70"
                      >
                        <Trash2 size={12} />
                      </span>
                    </button>
                  ))}
              </div>
            ))}
          </div>
        </aside>

        {/* --- composer -------------------------------------------------- */}
        <section className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-[40px] shrink-0 items-center gap-2 border-b border-line px-3">
            {editing ? (
              <input
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                className="h-[24px] flex-1 rounded border border-line bg-surface-2 px-2 text-[12px] text-ink outline-none focus:border-accent"
              />
            ) : (
              <span className="flex-1 truncate text-[12.5px] font-medium">
                {selected?.title ?? "Free-form prompt"}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="grid h-6 w-6 place-items-center rounded text-muted hover:bg-surface-3 hover:text-ink"
            >
              <X size={14} />
            </button>
          </header>

          <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
            {/* Variable fields */}
            {!editing && selected && selected.vars.length > 0 && (
              <div className="grid shrink-0 grid-cols-2 gap-2">
                {selected.vars.map((v) => (
                  <label key={v} className="flex flex-col gap-1">
                    <span className="font-mono text-[10.5px] text-faint">
                      {`{{${v}}}`}
                    </span>
                    <textarea
                      rows={v === "content" || v === "code" ? 3 : 1}
                      value={values[v] ?? ""}
                      onChange={(e) =>
                        setValues((s) => ({ ...s, [v]: e.target.value }))
                      }
                      className="resize-none rounded border border-line bg-surface-2 px-2 py-1.5 text-[12px] text-ink outline-none focus:border-accent"
                    />
                  </label>
                ))}
              </div>
            )}

            {editing ? (
              <textarea
                value={editing.body}
                placeholder="Template body. Use {{placeholders}} for fill-in fields."
                onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                className="min-h-0 flex-1 resize-none rounded border border-line bg-surface-2 p-2.5 font-mono text-[12px] leading-relaxed text-ink outline-none focus:border-accent"
              />
            ) : selected ? (
              <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded border border-line-soft bg-surface-2/60 p-2.5 font-mono text-[11.5px] leading-relaxed text-muted">
                {rendered}
              </div>
            ) : (
              <textarea
                value={freeform}
                placeholder="Type a prompt to inject…"
                onChange={(e) => setFreeform(e.target.value)}
                className="min-h-0 flex-1 resize-none rounded border border-line bg-surface-2 p-2.5 text-[12.5px] leading-relaxed text-ink outline-none focus:border-accent"
              />
            )}
          </div>

          <footer className="flex h-[46px] shrink-0 items-center gap-2 border-t border-line px-3">
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
              <input
                type="checkbox"
                checked={settings.injectAppend}
                onChange={(e) => store.setSetting("injectAppend", e.target.checked)}
              />
              Append
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
              <input
                type="checkbox"
                checked={settings.injectAutoSend}
                onChange={(e) => store.setSetting("injectAutoSend", e.target.checked)}
              />
              Auto-send
            </label>

            <div className="flex-1" />

            {editing ? (
              <>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded border border-line px-3 py-1 text-[11.5px] text-muted hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    store.saveTemplate(editing);
                    setSelectedId(editing.id);
                    setEditing(null);
                  }}
                  className="rounded bg-accent px-3 py-1 text-[11.5px] font-medium text-white"
                >
                  Save template
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!rendered.trim() || liveTargets.length === 0}
                  onClick={() => {
                    void store.broadcastPrompt(rendered);
                    onClose();
                  }}
                  title={`Send to all ${liveTargets.length} live tab(s)`}
                  className="flex items-center gap-1.5 rounded border border-line px-3 py-1 text-[11.5px] text-muted transition-colors hover:text-ink disabled:opacity-40"
                >
                  <Megaphone size={13} />
                  Broadcast ({liveTargets.length})
                </button>
                <button
                  type="button"
                  disabled={!rendered.trim() || !activeId}
                  onClick={() => {
                    void store.injectPrompt(rendered);
                    onClose();
                  }}
                  className="flex items-center gap-1.5 rounded bg-accent px-3 py-1 text-[11.5px] font-medium text-white disabled:opacity-40"
                >
                  <Send size={13} />
                  Inject
                </button>
              </>
            )}
          </footer>
        </section>
      </div>
    </div>
  );
}
