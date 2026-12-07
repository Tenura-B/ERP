"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex h-9 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

type SelectOption = {
  value: string;
  label: React.ReactNode;
  disabled: boolean;
};

function collectOptions(children: React.ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as {
      value?: string | number;
      disabled?: boolean;
      children?: React.ReactNode;
    };
    if (child.type === "option") {
      const text = React.Children.toArray(props.children)
        .map((c) =>
          typeof c === "string" || typeof c === "number" ? String(c) : ""
        )
        .join("");
      out.push({
        value: String(props.value ?? text),
        label: props.children,
        disabled: Boolean(props.disabled),
      });
    } else if (props.children) {
      out.push(...collectOptions(props.children));
    }
  });
  return out;
}

/**
 * Drop-in replacement for <select>: same props and onChange(e.target.value) API,
 * but the option list is a floating panel rendered in a portal, so it is never
 * clipped by (or overflows) modals, and is sized to the trigger.
 */
export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(function Select(
  {
    className,
    children,
    value,
    defaultValue,
    onChange,
    disabled,
    id,
    name,
    required,
    title,
    ...rest
  },
  ref
) {
  const options = React.useMemo(() => collectOptions(children), [children]);
  const isControlled = value !== undefined;
  const [inner, setInner] = React.useState(
    String(defaultValue ?? options[0]?.value ?? "")
  );
  const current = isControlled ? String(value) : inner;
  const selected = options.find((o) => o.value === current);

  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(-1);
  const [box, setBox] = React.useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const uid = React.useId();

  const place = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const gap = 6;
    const below = window.innerHeight - r.bottom - gap - 12;
    const above = r.top - gap - 12;
    const openUp = below < 180 && above > below;
    const maxHeight = Math.max(120, Math.min(280, openUp ? above : below));
    // Keep the panel inside the viewport horizontally.
    const width = Math.min(r.width, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    setBox({
      left,
      width,
      maxHeight,
      ...(openUp
        ? { bottom: window.innerHeight - r.top + gap }
        : { top: r.bottom + gap }),
    });
  }, []);

  React.useLayoutEffect(() => {
    if (!open) return;
    place();
    const onMove = (e: Event) => {
      if (listRef.current?.contains(e.target as Node)) return;
      place();
    };
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || listRef.current?.contains(t))
        return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  React.useEffect(() => {
    if (open) {
      listRef.current
        ?.querySelector('[data-active="true"]')
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [open, active]);

  const commit = (opt: SelectOption) => {
    if (opt.disabled) return;
    if (!isControlled) setInner(opt.value);
    const target = { value: opt.value, name: name ?? "", id: id ?? "" };
    onChange?.({
      target,
      currentTarget: target,
    } as unknown as React.ChangeEvent<HTMLSelectElement>);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const openList = () => {
    if (disabled) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === current)));
    setOpen(true);
  };

  const step = (dir: 1 | -1) => {
    if (!options.length) return;
    let i = active;
    for (let n = 0; n < options.length; n++) {
      i = (i + dir + options.length) % options.length;
      if (!options[i].disabled) break;
    }
    setActive(i);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (options[active]) commit(options[active]);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <>
      {/* Hidden native select keeps form semantics (required, name, ref). */}
      <select
        ref={ref}
        name={name}
        required={required}
        disabled={disabled}
        value={current}
        onChange={() => {}}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute h-0 w-0 opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.value}
          </option>
        ))}
      </select>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${uid}-list`}
        aria-label={rest["aria-label"]}
        title={title}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={cn(
          "group flex h-9 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-white px-3 text-left text-[13px] text-slate-900 shadow-[0_1px_2px_rgb(15_23_42/0.04)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-70",
          open && "border-[var(--primary)] ring-2 ring-sky-500/20",
          className
        )}
      >
        <span
          className={cn("min-w-0 flex-1 truncate", !selected && "text-slate-400")}
        >
          {selected ? selected.label : "Select…"}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:text-slate-600",
            open && "rotate-180 text-[var(--primary)]"
          )}
        />
      </button>
      {open &&
        box &&
        createPortal(
          <div
            ref={listRef}
            id={`${uid}-list`}
            role="listbox"
            style={{
              position: "fixed",
              left: box.left,
              width: box.width,
              top: box.top,
              bottom: box.bottom,
              maxHeight: box.maxHeight,
            }}
            className="z-[200] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-1 shadow-[0_12px_32px_-8px_rgb(15_23_42/0.25),0_2px_6px_rgb(15_23_42/0.06)]"
          >
            {options.length === 0 && (
              <div className="px-3 py-2 text-xs text-slate-400">No options</div>
            )}
            {options.map((o, i) => {
              const isSel = o.value === current;
              return (
                <div
                  key={`${o.value}-${i}`}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled}
                  data-active={i === active}
                  onMouseEnter={() => !o.disabled && setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commit(o)}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px]",
                    i === active && "bg-slate-100",
                    isSel && "font-semibold text-[var(--primary)]",
                    o.disabled && "cursor-not-allowed opacity-40"
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {isSel && (
                    <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                  )}
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
});
Select.displayName = "Select";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "flex min-h-[76px] w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-sky-500/20",
      className
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("block text-xs font-medium text-slate-700 mb-1.5", className)}
      {...props}
    />
  );
}
