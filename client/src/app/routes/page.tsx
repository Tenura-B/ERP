import { Suspense } from "react";
import { RoutePlanView } from "@/features/routes/route-plan-view";

export default function RoutesPage() {
  return (
    <Suspense>
      <RoutePlanView />
    </Suspense>
  );
}
