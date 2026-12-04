"use client";

import * as React from "react";
import { MoreHorizontal, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface RowActionItem {
  label: string;
  icon?: React.ReactNode;
  tone?: "default" | "emerald" | "amber" | "danger";
  disabled?: boolean;
  onClick: () => void;
}

interface RowActionMenuProps {
  primaryAction?: {
    label: string;
    icon?: React.ReactNode;
    variant?: "outline" | "emerald" | "ghost";
    disabled?: boolean;
    onClick: () => void;
  } | null;
  items: RowActionItem[];
  disabled?: boolean;
  menuLabel?: string;
}

const TONE_CLASSES: Record<NonNullable<RowActionItem["tone"]>, string> = {
  default: "text-slate-700 hover:bg-slate-100",
  emerald: "text-emerald-700 hover:bg-emerald-50",
  amber: "text-amber-700 hover:bg-amber-50",
  danger: "text-rose-600 hover:bg-rose-50",
};

/**
 * Compact per-row actions: optional single primary button plus a fixed-position overflow menu
 * so actions never crowd table columns or clip inside horizontal scroll containers.
 */
export function RowActionMenu({
  primaryAction,
  items,
  disabled = false,
  menuLabel = "More actions",
}: RowActionMenuProps) {
  const [open, setOpen] = React.useState(false);
  const [coords, setCoords] = React.useState<{
    top?: number;
    bottom?: number;
    right: number;
  } | null>(null);
  const buttonRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        buttonRef.current?.contains(target)
      ) {
        return;
      }
      close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const toggleMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (open) {
      setOpen(false);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const estimatedHeight = items.length * 34 + 16;
    const openUpward = rect.bottom + estimatedHeight > window.innerHeight;
    setCoords({
      top: openUpward ? undefined : rect.bottom + 6,
      bottom: openUpward
        ? Math.max(8, window.innerHeight - rect.top + 6)
        : undefined,
      right: Math.max(8, window.innerWidth - rect.right),
    });
    setOpen(true);
  };

  return (
    <div
      className="flex items-center justify-end gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      {primaryAction && (
        <Button
          size="sm"
          variant={primaryAction.variant ?? "outline"}
          disabled={disabled || primaryAction.disabled}
          onClick={primaryAction.onClick}
        >
          {primaryAction.icon}
          {primaryAction.label}
        </Button>
      )}
      {items.length > 0 && (
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          title={menuLabel}
          disabled={disabled}
          onClick={toggleMenu}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-slate-500 transition-colors hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      )}

      {open && coords && (
        <div
          ref={menuRef}
          role="menu"
          style={{ top: coords.top, bottom: coords.bottom, right: coords.right }}
          className="fixed z-50 w-48 rounded-lg border border-slate-200 bg-white p-1 text-left shadow-lg"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={disabled || item.disabled}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 cursor-pointer",
                TONE_CLASSES[item.tone ?? "default"]
              )}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface ColumnToggleOption {
  id: string;
  label: string;
  checked: boolean;
  onToggle: (checked: boolean) => void;
}

interface ColumnVisibilityMenuProps {
  visibleCount: number;
  options: ColumnToggleOption[];
}

/** Popover menu letting operators opt into secondary table columns without cluttering defaults. */
export function ColumnVisibilityMenu({
  visibleCount,
  options,
}: ColumnVisibilityMenuProps) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={containerRef}>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        Columns ({visibleCount})
      </Button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1.5 w-56 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Optional Columns
          </p>
          {options.map((opt) => (
            <label
              key={opt.id}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={opt.checked}
                onChange={(e) => opt.onToggle(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#163b6b] focus:ring-[#163b6b]"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
