"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  size?: "md" | "lg" | "xl" | "2xl" | "full";
  variant?: "dialog" | "drawer";
  printable?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  size = "lg",
  variant = "dialog",
  printable = false,
}: ModalProps) {
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  React.useEffect(() => {
    if (!open || !printable) return;
    document.body.classList.add("printing-modal");
    return () => {
      document.body.classList.remove("printing-modal");
    };
  }, [open, printable]);

  if (!open || typeof document === "undefined") return null;

  const sizeClass =
    size === "md"
      ? "max-w-md"
      : size === "xl"
        ? "max-w-3xl"
        : size === "2xl"
          ? "max-w-5xl"
          : size === "full"
            ? "max-w-[1400px] sm:h-[94vh] sm:max-h-[94vh]"
            : "max-w-xl";

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-0 sm:p-4",
        printable ? "modal-printable" : "no-print"
      )}
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "bg-white text-slate-900 border border-slate-200 shadow-xl flex flex-col w-full overflow-hidden",
          printable && "modal-printable-card",
          variant === "drawer"
            ? "fixed right-0 top-0 bottom-0 h-full rounded-none sm:rounded-l-2xl max-w-2xl"
            : cn("rounded-none sm:rounded-xl h-full sm:h-auto max-h-full sm:max-h-[90vh]", sizeClass)
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4 no-print">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs text-slate-500">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div
          className={cn(
            "flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5",
            printable && "modal-printable-body"
          )}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
