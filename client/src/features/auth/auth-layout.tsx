"use client";

import React from "react";
import Image from "next/image";
import { Boxes, ShieldCheck, Zap } from "lucide-react";

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  badgeText?: string;
  children: React.ReactNode;
}

export function DrinkFlowMark({ size = "md" }: { size?: "sm" | "md" }) {
  const dim = size === "sm" ? "h-8 w-8 rounded-lg" : "h-9 w-9 rounded-xl";
  return (
    <span
      className={`relative inline-flex ${dim} shrink-0 overflow-hidden shadow-sm ring-1 ring-white/20`}
    >
      <Image
        src="/images/logo.jpg"
        alt="DrinkFlow logo"
        fill
        sizes="36px"
        className="object-cover scale-[1.45]"
        priority
      />
    </span>
  );
}

const HIGHLIGHTS = [
  {
    icon: Zap,
    title: "Dispatch faster",
    description:
      "Process wholesale orders, counter POS sales, and route loading in seconds.",
  },
  {
    icon: Boxes,
    title: "FEFO batch control",
    description:
      "Track expiry dates, stock reservations, and warehouse movements accurately.",
  },
  {
    icon: ShieldCheck,
    title: "Role-based security",
    description:
      "Admin-managed roles, Argon2id hashing, and rotating HttpOnly sessions.",
  },
] as const;

export function AuthLayout({
  title,
  subtitle,
  badgeText,
  children,
}: AuthLayoutProps) {
  return (
    <div className="min-h-screen w-full bg-white p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-[1.05fr_1fr]">
      {/* Left Deep Emerald Gradient Showcase Panel */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden rounded-[22px] bg-gradient-to-tr from-[#042319] via-[#074431] to-[#129b6e] p-10 xl:p-12 text-white select-none">
        {/* Soft emerald ambient lighting */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_12%,rgba(52,211,153,0.34),transparent_55%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_92%,rgba(2,20,14,0.72),transparent_58%)]"
        />

        {/* Top-left brand lockup */}
        <div className="relative z-10 flex items-center gap-3">
          <DrinkFlowMark size="md" />
          <span className="text-[19px] font-bold tracking-tight text-white">
            DrinkFlow
          </span>
        </div>

        {/* Center/Bottom Hero Headline & 3 Feature Rows */}
        <div className="relative z-10 my-auto pt-8 max-w-lg">
          <h2 className="text-[34px] xl:text-[42px] font-extrabold uppercase leading-[1.06] tracking-[-0.02em] text-white">
            Control every
            <br />
            batch &amp; route
            <br />
            today.
          </h2>
          <p className="mt-4 text-[14.5px] leading-relaxed text-emerald-50/80">
            Manage warehouse FEFO stock, route dispatches, customer ledgers,
            and counter POS from one unified platform.
          </p>

          <div className="mt-9 space-y-5">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#d3f3e6] text-[#063828] shadow-xs">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-[15px] font-semibold leading-snug text-white">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-emerald-100/75">
                      {item.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="relative z-10 text-xs text-emerald-100/55">
          DrinkFlow Beverage Distribution ERP
        </div>
      </div>

      {/* Right Minimal Credential Form Panel */}
      <div className="flex flex-col items-center justify-center px-5 py-8 sm:px-10 lg:px-14">
        {/* Mobile compact brand mark */}
        <div className="mb-6 flex items-center gap-2.5 lg:hidden">
          <DrinkFlowMark size="sm" />
          <span className="text-base font-bold text-slate-900">
            DrinkFlow ERP
          </span>
        </div>

        <div className="w-full max-w-[420px]">
          <div className="mb-7 flex flex-col items-center text-center">
            <h1 className="text-[28px] sm:text-[32px] font-bold leading-[1.15] tracking-[-0.025em] text-slate-900">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-2 text-sm text-slate-500">{subtitle}</p>
            )}
            {badgeText && (
              <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
                {badgeText}
              </span>
            )}
          </div>

          {children}
        </div>
      </div>
    </div>
  );
}
