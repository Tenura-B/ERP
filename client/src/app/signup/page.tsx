import { Suspense } from "react";
import { SignupView } from "@/features/auth/signup-view";

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full bg-[#e5e7eb] flex items-center justify-center text-sm text-slate-500">
          Loading registration...
        </div>
      }
    >
      <SignupView />
    </Suspense>
  );
}
