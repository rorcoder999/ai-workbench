import { useEffect, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export const cx = (...parts: Array<string | false | null | undefined>) =>
  parts.filter(Boolean).join(" ");

/** Ribbon command button. `size="lg"` is the Office-style big button. */
export function RibbonButton({
  icon: Icon,
  label,
  onClick,
  active,
  disabled,
  danger,
  size = "sm",
  title,
  accent,
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  size?: "sm" | "lg";
  title?: string;
  accent?: string;
}) {
  const big = size === "lg";
  return (
    <button
      type="button"
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "group flex items-center gap-2 rounded-md border border-transparent transition-colors",
        big
          ? "h-[58px] w-[70px] flex-col justify-center gap-1 px-1 text-[10.5px] leading-tight"
          : "h-[26px] px-2 text-[11.5px]",
        disabled
          ? "cursor-not-allowed text-faint opacity-50"
          : "text-ink hover:border-line hover:bg-surface-3",
        active && "border-line bg-surface-3",
        danger && !disabled && "hover:border-danger/40 hover:text-danger",
      )}
    >
      <Icon
        size={big ? 19 : 14}
        strokeWidth={1.75}
        className={cx("shrink-0", !disabled && "text-muted group-hover:text-ink")}
        style={accent && !disabled ? { color: accent } : undefined}
      />
      <span className={cx(big && "text-center", "truncate")}>{label}</span>
    </button>
  );
}

/** Labelled cluster of ribbon commands, with the Office-style caption rail. */
export function RibbonGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full shrink-0 flex-col border-r border-line-soft px-2.5 pt-1.5 pb-0.5">
      <div className="flex flex-1 items-start gap-1">{children}</div>
      <div className="pt-1 text-center text-[10px] font-medium tracking-wide text-faint">
        {title}
      </div>
    </div>
  );
}

export function IconButton({
  icon: Icon,
  onClick,
  title,
  active,
  danger,
  size = 14,
  className,
}: {
  icon: LucideIcon;
  onClick?: (e: React.MouseEvent) => void;
  title: string;
  active?: boolean;
  danger?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={cx(
        "grid h-6 w-6 shrink-0 place-items-center rounded transition-colors",
        active ? "bg-surface-3 text-ink" : "text-muted hover:bg-surface-3 hover:text-ink",
        danger && "hover:text-danger",
        className,
      )}
    >
      <Icon size={size} strokeWidth={1.9} />
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span className="flex flex-col">
        <span className="text-[12.5px] text-ink">{label}</span>
        {hint && <span className="text-[11px] text-faint">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative mt-0.5 h-[18px] w-[32px] shrink-0 rounded-full transition-colors",
          checked ? "bg-accent" : "bg-surface-3",
        )}
      >
        <span
          className={cx(
            "absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all",
            checked ? "left-[16px]" : "left-[2px]",
          )}
        />
      </button>
    </label>
  );
}

/**
 * Numeric setting.
 *
 * Clamping happens on **commit** (blur / Enter), never per keystroke. The
 * earlier version clamped inside `onChange`, which rewrote the input on every
 * character: with `min=900`, typing the "1" of "1200" instantly became "900",
 * the caret jumped to the end, and the value was literally untypable. Any
 * field whose target value has more digits than its bound had the same fault.
 *
 * The draft is a string, not a number, so intermediate states ("", "-", "12")
 * are representable while typing.
 */
export function NumberField({
  value,
  onChange,
  label,
  hint,
  min,
  max,
  step = 1,
  suffix,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  // Track external changes (reset, another control) only while not editing,
  // so we never yank the field out from under the user's caret.
  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const parsed = Number(draft);
  const valid = draft.trim() !== "" && Number.isFinite(parsed);
  const outOfRange = valid && (parsed < min || parsed > max);

  const commit = () => {
    setFocused(false);
    if (!valid) {
      setDraft(String(value)); // revert junk
      return;
    }
    const clamped = Math.min(max, Math.max(min, parsed));
    setDraft(String(clamped));
    if (clamped !== value) onChange(clamped);
  };

  return (
    <label className="flex items-start justify-between gap-4 py-2">
      <span className="flex flex-col">
        <span className="text-[12.5px] text-ink">{label}</span>
        {hint && <span className="text-[11px] text-faint">{hint}</span>}
        {outOfRange && (
          <span className="text-[11px] text-warn">
            Allowed range is {min}–{max}; it will snap when you leave the field.
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <input
          type="number"
          inputMode="numeric"
          value={draft}
          min={min}
          max={max}
          step={step}
          onFocus={(e) => {
            setFocused(true);
            e.currentTarget.select(); // typing replaces, rather than appends
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setDraft(String(value));
              e.currentTarget.blur();
            }
          }}
          className={cx(
            "h-[26px] w-[76px] rounded border bg-surface-2 px-2 text-right text-[12px] text-ink outline-none",
            outOfRange ? "border-warn" : "border-line focus:border-accent",
          )}
        />
        {suffix && <span className="w-6 text-[11px] text-faint">{suffix}</span>}
      </span>
    </label>
  );
}

export function Divider() {
  return <div className="my-2 h-px bg-line-soft" />;
}
