/**
 * Typed runtime environment configuration for the DrinkFlow ERP client.
 * Configure values in `.env.local` (see `.env.example`).
 */
export const env = {
  appName: process.env.NEXT_PUBLIC_APP_NAME ?? "Samsons Distributing OS",
  appEnv: process.env.NEXT_PUBLIC_APP_ENV ?? "development",
  apiUrl: (
    process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000/api"
  ).replace(/\/+$/, ""),
  internalApiUrl: (
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:5000/api"
  ).replace(/\/+$/, ""),
} as const;
