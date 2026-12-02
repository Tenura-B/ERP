"use client";

import * as React from "react";
import { localTodayIso } from "@/lib/utils";

const noopSubscribe = () => () => {};

/** Returns the browser's current local YYYY-MM-DD date after hydration, avoiding SSR prerender time evaluation. */
export function useLocalTodayIso(): string {
  return React.useSyncExternalStore(
    noopSubscribe,
    () => localTodayIso(),
    () => ""
  );
}
