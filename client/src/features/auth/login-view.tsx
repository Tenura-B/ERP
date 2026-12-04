"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, Eye, EyeOff, Loader2, Lock, Terminal } from "lucide-react";
import { env } from "@/lib/env";
import { useErp } from "@/store/erp-store";
import { AuthLayout } from "./auth-layout";

const DEV_ROLE_ACCOUNTS = [
  { label: "Dev Admin", role: "Admin", email: "dev-admin@drinkflow.local" },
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
      title="Sign in to your DrinkFlow account"
      subtitle="Enter your credentials to access your distribution workspace"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs text-red-700"
          >
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="login-email"
            className="mb-1.5 block text-[13px] font-semibold text-slate-800"
          >
            Email address
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com"
            className="h-11 w-full rounded-xl border border-transparent bg-[#f3f4f6] px-4 text-[14px] text-slate-900 placeholder:text-slate-400 transition focus:border-[#093827]/30 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#093827]/15"
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="mb-1.5 block text-[13px] font-semibold text-slate-800"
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
              className="h-11 w-full rounded-xl border border-transparent bg-[#f3f4f6] pl-4 pr-11 text-[14px] text-slate-900 placeholder:text-slate-400 transition focus:border-[#093827]/30 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#093827]/15"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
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
          className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#093827] px-6 text-[14.5px] font-semibold text-white shadow-sm transition hover:bg-[#06291c] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{submitting ? "Signing in..." : "Sign in"}</span>
          {!submitting && <ArrowUpRight className="h-4 w-4" />}
        </button>

        <p className="pt-1 text-center text-xs leading-relaxed text-slate-400">
          Employee access is managed by your DrinkFlow ERP administrator and
          protected with Argon2id encryption.
        </p>

        {env.devLoginEnabled && (
          <div className="mt-3 rounded-xl border border-dashed border-emerald-200 bg-emerald-50/50 p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-[#093827]" />
                Developer Quick Sign-In
              </span>
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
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
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-60 cursor-pointer"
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
