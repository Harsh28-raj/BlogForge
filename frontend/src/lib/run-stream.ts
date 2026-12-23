import { ApiError, isAbort, request } from "./api/client";
import type { RunEvent, Status } from "./api/types";
import { createSseParser } from "./sse";

export type StreamStatus = "connecting" | "live" | "reconnecting";

interface StreamOptions {
  signal: AbortSignal;
  onEvent: (event: RunEvent) => void;
  onStatus?: (status: StreamStatus) => void;
  /** Overridable for tests. */
  backoff?: (attempt: number) => number;
  idleTimeout?: number;
}

const FINISHED: Status[] = ["completed", "failed", "cancelled"];

export const isTerminal = (event: RunEvent) =>
  event.type === "done" ||
  event.type === "failed" ||
  event.type === "cancelled" ||
  (event.type === "snapshot" && FINISHED.includes(event.data.status));

const defaultBackoff = (attempt: number) => Math.min(1000 * 2 ** attempt, 15_000) * (0.75 + Math.random() * 0.5);

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      globalThis.removeEventListener?.("online", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
    globalThis.addEventListener?.("online", finish, { once: true });
  });
}

/**
 * Follows a run until it finishes, reconnecting when the connection drops. Every connection
 * starts with a snapshot, so nothing has to be replayed. Rejects only when retrying is pointless.
 */
export async function followRun(
  blogId: string,
  { signal, onEvent, onStatus, backoff = defaultBackoff, idleTimeout = 45_000 }: StreamOptions,
): Promise<void> {
  let attempt = 0;
  onStatus?.("connecting");
  while (!signal.aborted) {
    const connection = new AbortController();
    const abort = () => connection.abort();
    signal.addEventListener("abort", abort, { once: true });
    // The server pings every 15 s; a longer silence means a dead socket that will never error by itself.
    let idle = setTimeout(abort, idleTimeout);
    let retryAfter: number | null = null;
    try {
      const response = await request(`/blogs/${encodeURIComponent(blogId)}/events`, {
        signal: connection.signal,
        headers: { Accept: "text/event-stream" },
      });
      if (!response.body) throw new ApiError("This browser cannot read live progress.", 0, "unsupported");
      let finished = false;
      const parser = createSseParser((frame) => {
        if (finished || signal.aborted) return;
        let event: RunEvent;
        try {
          event = { type: frame.event, data: JSON.parse(frame.data) } as RunEvent;
        } catch {
          return;
        }
        if (event.type === "snapshot") {
          attempt = 0;
          onStatus?.("live");
        }
        finished = isTerminal(event);
        onEvent(event);
      });
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(idle);
        idle = setTimeout(abort, idleTimeout);
        parser.push(value);
        if (finished) {
          void reader.cancel().catch(() => {});
          return;
        }
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && !error.unreachable && error.status < 500 && error.status !== 429) throw error;
      if (error instanceof ApiError) retryAfter = error.retryAfter;
      else if (!isAbort(error) && !(error instanceof TypeError)) throw error;
    } finally {
      clearTimeout(idle);
      signal.removeEventListener("abort", abort);
      connection.abort();
    }
    if (signal.aborted) return;
    onStatus?.("reconnecting");
    await wait(retryAfter ? retryAfter * 1000 : backoff(attempt++), signal);
  }
}
