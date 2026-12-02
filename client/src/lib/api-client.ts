import { env } from "@/lib/env";

export class ApiError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

export interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  token?: string;
  baseUrl?: string;
  skipAuthRefresh?: boolean;
}

const AUTH_NO_RETRY_PATHS = [
  "/auth/login",
  "/auth/signup",
  "/auth/refresh",
  "/auth/logout",
  "/auth/setup-status",
];

let refreshPromise: Promise<boolean> | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

function buildUrl(path: string, baseUrl: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${baseUrl}${normalizedPath}`;
}

async function tryRefreshSession(baseUrl: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!refreshPromise) {
    refreshPromise = fetch(buildUrl("/auth/refresh", baseUrl), {
      method: "POST",
      credentials: "include",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function shouldSkipRefresh(path: string, skipAuthRefresh?: boolean): boolean {
  if (skipAuthRefresh) return true;
  return AUTH_NO_RETRY_PATHS.some((p) => path.includes(p));
}

async function parseResponsePayload(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  return response.text();
}

function extractErrorMessage(payload: unknown, status: number): string {
  if (typeof payload === "object" && payload !== null && "message" in payload) {
    const rawMsg = (payload as { message?: unknown }).message;
    if (typeof rawMsg === "string") return rawMsg;
    if (Array.isArray(rawMsg) && rawMsg.length > 0) {
      return rawMsg.map(String).join(", ");
    }
  }
  return `Request failed with status ${status}`;
}

/**
 * Shared HTTP client configured with cookie credentials and automatic
 * deduplicated refresh-token rotation on 401 responses.
 */
async function request<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  options: RequestOptions = {},
  hasRetried = false
): Promise<T> {
  const {
    body,
    token,
    headers: customHeaders,
    baseUrl = typeof window === "undefined" ? env.internalApiUrl : env.apiUrl,
    skipAuthRefresh,
    ...rest
  } = options;

  const headers = new Headers(customHeaders);
  if (body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(buildUrl(path, baseUrl), {
    method,
    headers,
    credentials: "include",
    body: body !== undefined ? JSON.stringify(body) : undefined,
    ...rest,
  });

  if (
    response.status === 401 &&
    !hasRetried &&
    !shouldSkipRefresh(path, skipAuthRefresh)
  ) {
    const refreshed = await tryRefreshSession(baseUrl);
    if (refreshed) {
      return request<T>(method, path, options, true);
    }
    unauthorizedHandler?.();
  }

  const payload = await parseResponsePayload(response);

  if (!response.ok) {
    throw new ApiError(
      extractErrorMessage(payload, response.status),
      response.status,
      payload
    );
  }

  return payload as T;
}

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    request<T>("GET", path, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("POST", path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PUT", path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, { ...options, body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    request<T>("DELETE", path, options),
};
