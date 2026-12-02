import { Suspense } from "react";
import { LoginView } from "@/features/auth/login-view";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full bg-[#e5e7eb] flex items-center justify-center text-sm text-slate-500">
          Loading sign-in...
        </div>
      }
    >
      <LoginView />
    </Suspense>
  );
}
