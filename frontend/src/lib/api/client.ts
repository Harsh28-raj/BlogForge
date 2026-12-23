import { getWorkspaceId } from "../workspace";

export const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/+$/, "");
export const API_BASE = `${API_ORIGIN}/api/v1`;

export class ApiError extends Error {
  readonly name = "ApiError";
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly fields: Record<string, string> | null = null,
    readonly retryAfter: number | null = null,
  ) {
    super(message);
  }
  /** Nobody answered, or a proxy answered for a server that is still starting. */
  get unreachable() {
    return this.code === "unreachable";
  }
}

export const isAbort = (error: unknown) => (error as { name?: string } | null)?.name === "AbortError";
export const errorMessage = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Try again.";

const unreachable = (status = 0) =>
  new ApiError("The BlogForge server did not answer. It may still be starting, so try again in a moment.", status, "unreachable");

export async function toApiError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const error = (body as { error?: { code?: string; message?: string; fields?: Record<string, string> | null } } | null)?.error;
  if (!error?.code) {
    // Hosting proxies answer 502-504 with their own HTML while a sleeping server boots.
    if (response.status >= 502 && response.status <= 504) return unreachable(response.status);
    return new ApiError(`The server answered with an unexpected error (${response.status}).`, response.status, "unknown");
  }
  const wait = Number(response.headers.get("Retry-After"));
  return new ApiError(
    error.message || "The server refused the request.",
    response.status,
    error.code,
    error.fields ?? null,
    Number.isFinite(wait) && wait > 0 ? wait : null,
  );
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export async function request(path: string, { method = "GET", body, signal, headers }: RequestOptions = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(API_BASE + path, {
      method,
      signal,
      headers: {
        "X-Workspace-Id": getWorkspaceId(),
        ...(body === undefined ? null : { "Content-Type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw unreachable();
  }
  if (!response.ok) throw await toApiError(response);
  return response;
}

export async function requestJson<T>(path: string, options?: RequestOptions): Promise<T> {
  return (await request(path, options)).json() as Promise<T>;
}

/** The text was changed elsewhere after this page loaded it. The server saved nothing. */
export const isStaleText = (error: unknown) => error instanceof ApiError && error.status === 409 && !!error.fields?.text_version;

/** Image urls in the contract are relative to the API origin, not to this site. */
export function resolveAsset(url: string): string {
  return url.startsWith("/api/") ? API_ORIGIN + url : url;
}
