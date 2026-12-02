"use client";

import React from "react";
import { ShieldCheck } from "lucide-react";

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  badgeText?: string;
  children: React.ReactNode;
}

export function DrinkFlowMark({ size = "md" }: { size?: "sm" | "md" }) {
  const dim = size === "sm" ? "h-8 w-8 rounded-full" : "h-7 w-7 rounded-lg";
  return (
    <span
      className={`inline-flex ${dim} items-center justify-center bg-gradient-to-br from-[#0f294a] via-[#173f73] to-[#2563eb] text-white shadow-sm ring-1 ring-black/10`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={size === "sm" ? "h-4 w-4" : "h-4 w-4"}
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 2.5C12 2.5 6 9.4 6 14a6 6 0 0 0 12 0c0-4.6-6-11.5-6-11.5Z" />
        <path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5" opacity="0.85" />
      </svg>
    </span>
  );
}

export function AuthLayout({
  title,
  subtitle,
  badgeText,
  children,
}: AuthLayoutProps) {
  return (
    <div className="min-h-screen w-full bg-[#e5e7eb] px-4 py-6 sm:px-6 sm:py-10 flex items-center justify-center">
      <div className="w-full max-w-[1060px] rounded-[28px] bg-white p-3.5 sm:p-4 shadow-[0_28px_70px_-24px_rgba(15,23,42,0.16)] ring-1 ring-black/[0.04] grid grid-cols-1 lg:grid-cols-2 min-h-[630px]">
        {/* Left Gradient Showcase Panel (inspired by clean luminous orb card) */}
        <div className="relative hidden lg:flex flex-col justify-between overflow-hidden rounded-[22px] bg-[#f4f7fc] p-8 text-slate-900 select-none">
          {/* Luminous overlapping gradient orbs */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -left-16 h-[420px] w-[420px] rounded-full bg-gradient-to-br from-white via-[#eef3fb] to-[#dbeafe]/70 shadow-[inset_0_0_40px_rgba(255,255,255,0.9)] ring-1 ring-white/80"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 right-[-80px] h-[440px] w-[440px] rounded-full bg-gradient-to-b from-[#eef3fc]/80 via-[#f8fafc] to-[#e0ecff]/70 ring-1 ring-white/90"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[30%] right-[16px] h-[165px] w-[165px] rounded-full bg-gradient-to-br from-[#93c5fd] via-[#3b82f6] to-[#1d4ed8] opacity-90 shadow-[0_24px_55px_-12px_rgba(37,99,235,0.55)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[45%] -right-24 h-[330px] w-[330px] rounded-full bg-gradient-to-tr from-[#dbeafe]/65 via-white/75 to-[#f1f5f9]/55 backdrop-blur-2xl ring-1 ring-white/80"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[48%] -left-12 h-[96px] w-[42px] rounded-full bg-gradient-to-b from-[#60a5fa] to-[#2563eb] opacity-90 blur-[1px]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#eaf1fb]/90 via-transparent to-transparent"
          />

          {/* Top-left brand lockup */}
          <div className="relative z-10 flex items-center gap-2.5">
            <DrinkFlowMark size="md" />
            <span className="text-base font-semibold tracking-tight text-slate-900">
              DrinkFlow
            </span>
          </div>

          {/* Bottom trust statement & frosted summary card */}
          <div className="relative z-10 mt-auto pt-12">
            <h2 className="text-2xl font-semibold leading-snug tracking-[-0.02em] text-slate-900">
              Control every batch and route, one dispatch at a time
            </h2>
            <div className="mt-3.5 space-y-1.5 text-[13.5px] leading-relaxed text-slate-600">
              <p>Your inventory, FEFO stock, and customer ledgers are protected.</p>
              <p>Every action is role-verified and recorded to an immutable audit trail.</p>
              <p>Sessions use Argon2id hashing and rotating HttpOnly tokens.</p>
            </div>

            <div className="mt-6 flex items-center gap-3.5 rounded-xl border border-white/85 bg-white/60 px-4 py-3 backdrop-blur-md shadow-[0_8px_24px_-12px_rgba(30,58,138,0.18)]">
              <div className="flex -space-x-2 shrink-0">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#0f294a] text-[10px] font-semibold text-white ring-2 ring-white">
                  AD
                </span>
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#2563eb] text-[10px] font-semibold text-white ring-2 ring-white">
                  WH
                </span>
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-700 text-[10px] font-semibold text-white ring-2 ring-white">
                  AC
                </span>
              </div>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-[#2563eb] shrink-0" />
                  Role-Based Access Control
                </p>
                <p className="truncate text-xs text-slate-500">
                  Admin-managed custom roles &amp; granular module permissions
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Minimal Credential Form Panel */}
        <div className="flex flex-col items-center justify-center px-5 py-8 sm:px-10 lg:px-12">
          {/* Mobile compact brand mark */}
          <div className="mb-4 flex items-center gap-2 lg:hidden">
            <DrinkFlowMark size="md" />
            <span className="text-base font-semibold text-slate-900">DrinkFlow ERP</span>
          </div>

          <div className="w-full max-w-[380px]">
            <div className="mb-7 flex flex-col items-center text-center">
              <div className="mb-3.5 hidden lg:inline-flex">
                <DrinkFlowMark size="sm" />
              </div>
              <h1 className="text-[26px] font-bold tracking-[-0.025em] text-slate-900">
                {title}
              </h1>
              <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>
              {badgeText && (
                <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/80 px-3 py-1 text-xs font-medium text-blue-700">
                  {badgeText}
                </span>
              )}
            </div>

            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
