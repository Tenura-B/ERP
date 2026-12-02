"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, Eye, EyeOff, Loader2, Shield } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { useErp } from "@/store/erp-store";
import { AuthLayout } from "./auth-layout";

function evaluatePasswordRules(password: string) {
  return [
    { label: "8+ chars", met: password.length >= 8 },
    { label: "Uppercase", met: /[A-Z]/.test(password) },
    { label: "Lowercase", met: /[a-z]/.test(password) },
    { label: "Number", met: /[0-9]/.test(password) },
    { label: "Symbol", met: /[^A-Za-z0-9]/.test(password) },
  ];
}

export function SignupView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { authStatus, signup } = useErp();

  const [name, setName] = useState("");
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState(searchParams.get("invite") ?? "");
  const [showPassword, setShowPassword] = useState(false);
  const [needsInitialAdmin, setNeedsInitialAdmin] = useState<boolean | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const rules = useMemo(() => evaluatePasswordRules(password), [password]);
  const allRulesMet = rules.every((r) => r.met);

  useEffect(() => {
    if (authStatus === "authenticated") {
      router.replace("/");
    }
  }, [authStatus, router]);

  useEffect(() => {
    let active = true;
    apiClient
      .get<{ needsInitialAdmin: boolean }>("/auth/setup-status", {
        skipAuthRefresh: true,
      })
      .then((res) => {
        if (active) setNeedsInitialAdmin(res.needsInitialAdmin);
      })
      .catch(() => {
        if (active) setNeedsInitialAdmin(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!allRulesMet) {
      setError(
        "Password must be at least 8 characters and include uppercase, lowercase, number, and symbol."
      );
      return;
    }

    setSubmitting(true);
    const res = await signup({
      name: name.trim(),
      email: email.trim(),
      password,
      inviteCode: inviteCode.trim() || undefined,
    });
    setSubmitting(false);

    if (!res.ok) {
      setError(res.error ?? "Unable to create account.");
      return;
    }

    if (res.pendingApproval) {
      setPendingMessage(
        res.message ??
          "Account created and awaiting administrator approval before you can sign in."
      );
      return;
    }

    router.replace("/");
  }

  if (pendingMessage) {
    return (
      <AuthLayout
        title="Approval Required"
        subtitle="Your account has been registered safely"
      >
        <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-left">
          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="text-xs font-semibold text-amber-900">
                Pending Administrator Activation
              </p>
              <p className="mt-1 text-xs leading-relaxed text-amber-800">
                {pendingMessage}
              </p>
            </div>
          </div>
          <Link
            href="/login"
            className="flex h-10 w-full items-center justify-center rounded-lg bg-gradient-to-b from-[#2b2e33] to-[#111316] px-4 text-[13.5px] font-medium text-white shadow-sm"
          >
            Back to Sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Welcome to DrinkFlow"
      subtitle={
        needsInitialAdmin
          ? "Set up your primary Administrator account"
          : "Create your account to get started"
      }
      badgeText={
        needsInitialAdmin
          ? "Initial Workspace Setup · Becomes Admin"
          : undefined
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50/90 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="signup-name"
            className="mb-1.5 block text-[13px] font-medium text-slate-700"
          >
            Full name
          </label>
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Kasun Perera"
            className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-[14.5px] text-slate-900 placeholder:text-slate-400 transition focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
          />
        </div>

        <div>
          <label
            htmlFor="signup-email"
            className="mb-1.5 block text-[13px] font-medium text-slate-700"
          >
            Email
          </label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your work email"
            className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-[14.5px] text-slate-900 placeholder:text-slate-400 transition focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
          />
        </div>

        <div>
          <label
            htmlFor="signup-password"
            className="mb-1.5 block text-[13px] font-medium text-slate-700"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="signup-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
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
          {password.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {rules.map((rule) => (
                <span
                  key={rule.label}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                    rule.met
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {rule.met && <CheckCircle2 className="h-3 w-3" />}
                  {rule.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {needsInitialAdmin === false && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="signup-invite"
                className="text-[13px] font-medium text-slate-700"
              >
                Invite code{" "}
                <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Shield className="h-3 w-3" /> Instant activation
              </span>
            </div>
            <input
              id="signup-invite"
              type="text"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder="DF-XXXX-XXXX"
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 transition focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-b from-[#2b2e33] to-[#111316] px-4 text-[14.5px] font-medium text-white shadow-[0_8px_20px_-6px_rgba(17,19,22,0.55)] ring-1 ring-black/80 transition hover:from-[#1f2226] hover:to-[#08090b] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitting ? "Creating account..." : "Create an account"}
        </button>

        <div className="pt-1 text-center text-xs text-slate-500">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-blue-600 hover:text-blue-700 hover:underline"
          >
            Sign in
          </Link>
        </div>

        <p className="text-center text-xs leading-relaxed text-slate-400">
          {needsInitialAdmin
            ? "First registered user becomes Active Administrator. Later users require an invite code or Admin approval."
            : "Signups without an invite code are held as Pending until approved in Users & Roles."}
        </p>
      </form>
    </AuthLayout>
  );
}
