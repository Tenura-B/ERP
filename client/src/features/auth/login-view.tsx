"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2, Lock, Terminal } from "lucide-react";
import { env } from "@/lib/env";
import { useErp } from "@/store/erp-store";
import { AuthLayout } from "./auth-layout";

const DEV_ROLE_ACCOUNTS = [
  { label: "Dev Admin", role: "Admin", email: "dev-admin@drinkflow.local" },
  { label: "Manager", role: "Manager", email: "dev-manager@drinkflow.local" },
  { label: "Sales", role: "Sales Staff", email: "dev-sales@drinkflow.local" },
  {
    label: "Warehouse",
    role: "Warehouse Staff",
    email: "dev-warehouse@drinkflow.local",
  },
  {
    label: "Accountant",
    role: "Accountant",
    email: "dev-accountant@drinkflow.local",
  },
  { label: "Driver", role: "Driver", email: "dev-driver@drinkflow.local" },
] as const;

function safeRedirectTarget(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/";
  }
  return rawNext;
}

export function LoginView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeRedirectTarget(searchParams.get("next"));
  const { authStatus, login } = useErp();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [devLoadingEmail, setDevLoadingEmail] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus === "authenticated") {
      router.replace(nextPath);
    }
  }, [authStatus, nextPath, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const res = await login(email.trim(), password);
    setSubmitting(false);

    if (!res.ok) {
      setError(res.error ?? "Invalid email or password.");
      return;
    }

    router.replace(nextPath);
  }

  async function handleDevLogin(targetEmail: string) {
    setError(null);
    setDevLoadingEmail(targetEmail);
    setEmail(targetEmail);
    setPassword(env.devLoginPassword);

    const res = await login(targetEmail, env.devLoginPassword);
    setDevLoadingEmail(null);

    if (!res.ok) {
      const msg = res.error ?? "Dev login failed.";
      const isNetworkError =
        msg.toLowerCase().includes("failed to fetch") ||
        msg.toLowerCase().includes("network");
      setError(
        isNetworkError
          ? `Cannot reach the backend API (${env.apiUrl}). Start the server with "npm run start:dev" in server/ first.`
          : `${msg} Run "npm run seed:dev" in server/ first.`
      );
      return;
    }

    router.replace(nextPath);
  }

  return (
    <AuthLayout
      title="Welcome to DrinkFlow"
      subtitle="Sign in to access your distribution workspace"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/90 px-3 py-2.5 text-xs text-red-700"
          >
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="login-email"
            className="mb-1.5 block text-[13px] font-medium text-slate-700"
          >
            Email
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-[14.5px] text-slate-900 placeholder:text-slate-400 transition focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="mb-1.5 block text-[13px] font-medium text-slate-700"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-3.5 pr-10 text-[14.5px] text-slate-900 placeholder:text-slate-400 transition focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || devLoadingEmail !== null}
          className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-b from-[#2b2e33] to-[#111316] px-4 text-[14.5px] font-medium text-white shadow-[0_8px_20px_-6px_rgba(17,19,22,0.55)] ring-1 ring-black/80 transition hover:from-[#1f2226] hover:to-[#08090b] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting ? "Signing in..." : "Sign in"}
        </button>

        <p className="pt-1 text-center text-xs leading-relaxed text-slate-400">
          Employee access is managed by your DrinkFlow ERP administrator and
          protected with Argon2id encryption.
        </p>

        {env.devLoginEnabled && (
          <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/90 p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-blue-600" />
                Developer Quick Sign-In
              </span>
              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                Dev Only
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {DEV_ROLE_ACCOUNTS.map((acc) => {
                const isBusy = devLoadingEmail === acc.email;
                return (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={submitting || devLoadingEmail !== null}
                    onClick={() => void handleDevLogin(acc.email)}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                    {acc.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </form>
    </AuthLayout>
  );
}
