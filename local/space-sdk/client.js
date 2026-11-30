// Local shim for the client entry of @hatch/space-sdk.
//
// Mirrors the real SDK client's wire behavior for the parts this app uses:
//   - createActionClient() returns a Proxy; each property access yields an
//     async function that POSTs JSON {action, args, actionCallId} to
//     `./actions` (resolved against location.href) with an
//     `x-request-id: <actionCallId>` header.
//   - Success envelope (from the real client's readActionData): the server
//     responds with JSON `{data: <result>}`; the client returns `body.data`.
//     If the body carries a truthy `error` field it throws
//     `action <name> error: <error>`.
//   - Non-OK responses throw SpaceActionError carrying status /
//     retryAfterMs / retrySafe / code, like the real client.
//   - spaceQueryClient is a plain TanStack QueryClient with conservative
//     defaults (staleTime 30s, no refetch-on-focus, retry only for
//     explicitly retry-safe SpaceActionErrors, max 3 — same policy shape
//     as the real SDK).
// The real client also implements host-bridge auth refresh and cross-frame
// query invalidation; those are Muse-host features with no local
// equivalent and are intentionally omitted (documented in README.md).
import "./styles.css";
import { QueryClient } from "@tanstack/react-query";
import { createElement } from "react";

export class SpaceActionError extends Error {
  status;
  retryAfterMs;
  retrySafe;
  code;
  constructor(message, status, retryAfterMs, retrySafe = false, code) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.retrySafe = retrySafe;
    this.code = code;
    this.name = "SpaceActionError";
  }
}

export const PERMANENT_ACTION_STATUSES = new Set([
  400, 401, 403, 404, 409, 413, 415, 422,
]);
export const MAX_ACTION_RETRIES = 3;
const RETRY_BASE_MS = 1_000;
const RETRY_CAP_MS = 30_000;

export function shouldRetryAction(failureCount, error) {
  if (
    error instanceof SpaceActionError &&
    PERMANENT_ACTION_STATUSES.has(error.status)
  ) {
    return false;
  }
  return (
    error instanceof SpaceActionError &&
    error.retrySafe &&
    failureCount < MAX_ACTION_RETRIES
  );
}

export function actionRetryDelay(failureCount, error) {
  const ceiling = Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** failureCount);
  const floor =
    error instanceof SpaceActionError && error.retryAfterMs != null
      ? Math.min(RETRY_CAP_MS, Math.max(0, error.retryAfterMs))
      : 0;
  return floor + Math.random() * ceiling;
}

export const spaceQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: shouldRetryAction,
      retryDelay: actionRetryDelay,
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function installAuditSettleProbe(_queryClient = spaceQueryClient) {
  // No-op locally: the Muse audit harness does not exist here.
}
export function installSpaceQueryInvalidationListener(
  _queryClient = spaceQueryClient,
) {
  // No-op locally: no host frame posts invalidation messages.
}

// --- SafeAreaTopScrim (same geometry contract as the real component) ---
const TOP_SAFE_AREA_SCRIM_HEIGHT =
  "calc(var(--twsa-safe-area-inset-top) + min(2rem, var(--twsa-safe-area-inset-top)))";
const TOP_SAFE_AREA_INSET_HEIGHT = "var(--twsa-safe-area-inset-top)";
const TOP_SAFE_AREA_GRADIENT_MASK =
  "linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.99) 10%, rgba(0, 0, 0, 0.96) 20%, rgba(0, 0, 0, 0.90) 30%, rgba(0, 0, 0, 0.80) 40%, rgba(0, 0, 0, 0.67) 50%, rgba(0, 0, 0, 0.52) 60%, rgba(0, 0, 0, 0.36) 70%, rgba(0, 0, 0, 0.20) 80%, rgba(0, 0, 0, 0.08) 90%, rgba(0, 0, 0, 0) 100%)";

export function SafeAreaTopScrim({
  variant = "gradient",
  backgroundColor,
  zIndex = 40,
  className,
  style,
  ...props
}) {
  const resolvedBackgroundColor =
    backgroundColor ?? style?.backgroundColor ?? "var(--bg)";
  const managedStyle = {
    ...style,
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    zIndex,
    pointerEvents: "none",
    height:
      variant === "gradient"
        ? TOP_SAFE_AREA_SCRIM_HEIGHT
        : TOP_SAFE_AREA_INSET_HEIGHT,
    backgroundColor: resolvedBackgroundColor,
  };
  if (variant === "gradient") {
    managedStyle.maskImage = TOP_SAFE_AREA_GRADIENT_MASK;
    managedStyle.WebkitMaskImage = TOP_SAFE_AREA_GRADIENT_MASK;
  } else if (variant === "blur") {
    managedStyle.backdropFilter = style?.backdropFilter ?? "blur(12px)";
    managedStyle.WebkitBackdropFilter =
      style?.WebkitBackdropFilter ?? "blur(12px)";
  }
  return createElement("div", {
    ...props,
    "aria-hidden": props["aria-hidden"] ?? true,
    className,
    style: managedStyle,
  });
}

// --- File encoding helpers (same chunked algorithm as the real SDK) ---
export function bytesToBase64(bytes) {
  const native = bytes;
  if (typeof native.toBase64 === "function") {
    return native.toBase64();
  }
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

export async function fileToBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return {
    dataBase64: bytesToBase64(bytes),
    mimeType: file.type || "application/octet-stream",
  };
}

// --- Action client ---
const DEFAULT_ENDPOINT = "./actions";

function resolveEndpoint(relative) {
  const href = globalThis.location?.href;
  if (typeof href !== "string" || href.length === 0) {
    return relative;
  }
  const base = new URL(href);
  base.hash = "";
  base.search = "";
  return new URL(relative, base).toString();
}

function createActionCallId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `space-action-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

function parseRetryAfterMs(response) {
  const raw = response.headers.get("retry-after");
  if (raw == null) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  return undefined;
}

async function readActionErrorBody(response) {
  const text = await response.text();
  if (text.length === 0) return "";
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isActionRetrySafe(body) {
  return (
    body !== null &&
    typeof body === "object" &&
    "retrySafe" in body &&
    body.retrySafe === true
  );
}

function actionErrorCode(body) {
  return body !== null &&
    typeof body === "object" &&
    "code" in body &&
    typeof body.code === "string"
    ? body.code
    : undefined;
}

function actionFailureMessage(name, failure, status, body) {
  const error =
    body !== null && typeof body === "object" && "error" in body
      ? body.error
      : undefined;
  if (
    actionErrorCode(body) === "view_only" &&
    typeof error === "string" &&
    error.length > 0
  ) {
    return error;
  }
  const text = typeof body === "string" ? body : JSON.stringify(body ?? null);
  return `action ${name} ${failure}: ${status} ${text}`;
}

export function createActionClient(options = {}) {
  const endpoint = options.endpoint ?? resolveEndpoint(DEFAULT_ENDPOINT);
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const callAction = (action, args, actionCallId) =>
    fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-request-id": actionCallId,
      },
      body: JSON.stringify({
        action,
        args: args ?? {},
        actionCallId,
      }),
    });
  const readActionData = async (response, name) => {
    const body = await response.json();
    if (body && typeof body === "object" && "error" in body && body.error) {
      throw new Error(`action ${name} error: ${String(body.error)}`);
    }
    return body.data;
  };
  return new Proxy(
    {},
    {
      get(_target, name) {
        if (typeof name !== "string") return undefined;
        if (name === "then" || name === "catch" || name === "finally") {
          return undefined;
        }
        return async (args) => {
          const actionCallId = createActionCallId();
          const response = await callAction(name, args, actionCallId);
          if (!response.ok) {
            const body = await readActionErrorBody(response);
            throw new SpaceActionError(
              actionFailureMessage(name, "failed", response.status, body),
              response.status,
              parseRetryAfterMs(response),
              isActionRetrySafe(body),
              actionErrorCode(body),
            );
          }
          return readActionData(response, name);
        };
      },
    },
  );
}
