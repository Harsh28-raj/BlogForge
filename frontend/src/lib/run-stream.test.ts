import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { makeBlog, makeRunning } from "@/test/fixtures";
import { apiError, server, url } from "@/test/server";
import { ApiError } from "./api/client";
import { followRun } from "./run-stream";
import type { StreamStatus } from "./run-stream";

const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const respond = (text: string) => new HttpResponse(text, { headers: { "Content-Type": "text/event-stream" } });

function follow(signal = new AbortController().signal) {
  const events: string[] = [];
  const statuses: StreamStatus[] = [];
  const promise = followRun("b1", { signal, backoff: () => 1, onEvent: (e) => events.push(e.type), onStatus: (s) => statuses.push(s) });
  return { events, statuses, promise };
}

describe("followRun", () => {
  it("reconnects when the connection ends early and stops after a terminal event", async () => {
    let calls = 0;
    server.use(
      http.get(url("/blogs/b1/events"), ({ request }) => {
        expect(request.headers.get("X-Workspace-Id")).toBeTruthy();
        calls++;
        return calls === 1
          ? respond(frame("snapshot", makeRunning()) + "event: stage\ndata: {")
          : respond(frame("snapshot", makeRunning()) + frame("done", makeBlog()));
      }),
    );
    const { events, statuses, promise } = follow();
    await promise;
    expect(calls).toBe(2);
    expect(events).toEqual(["snapshot", "snapshot", "done"]);
    expect(statuses).toEqual(["connecting", "live", "reconnecting", "live"]);
  });

  it("does not reconnect when the snapshot is already finished", async () => {
    let calls = 0;
    server.use(http.get(url("/blogs/b1/events"), () => (calls++, respond(frame("snapshot", makeBlog())))));
    await follow().promise;
    expect(calls).toBe(1);
  });

  it("retries while the server is unreachable", async () => {
    let calls = 0;
    server.use(
      http.get(url("/blogs/b1/events"), () => (++calls < 3 ? new HttpResponse("<html>", { status: 502 }) : respond(frame("snapshot", makeBlog())))),
    );
    await follow().promise;
    expect(calls).toBe(3);
  });

  it("gives up on an error that retrying cannot fix", async () => {
    server.use(http.get(url("/blogs/b1/events"), () => apiError(404, "not_found", "Gone")));
    await expect(follow().promise).rejects.toBeInstanceOf(ApiError);
  });

  it("stops quietly when aborted", async () => {
    const controller = new AbortController();
    server.use(http.get(url("/blogs/b1/events"), () => respond(frame("snapshot", makeRunning()))));
    const { promise, events } = follow(controller.signal);
    await vi.waitFor(() => expect(events.length).toBeGreaterThan(0));
    controller.abort();
    await promise;
    const seen = events.length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events).toHaveLength(seen);
  });
});
