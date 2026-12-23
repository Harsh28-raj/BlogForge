import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/blogs";
import { errorMessage } from "@/lib/api/client";
import { isActive, useBlogKey, useInvalidateBlogs } from "@/lib/api/queries";
import type { Blog, RunEvent } from "@/lib/api/types";
import { followRun, isTerminal } from "@/lib/run-stream";
import type { StreamStatus } from "@/lib/run-stream";
import { initRun, reduceRun } from "@/lib/run-state";
import type { RunState } from "@/lib/run-state";
import { toast } from "@/lib/toast";

/** Text is drawn about ten times a second. Faster looks no different and costs slow machines their animations. */
const DRAW_MS = 90;
/** With no event for this long, a poll knows more than the stream does. */
const SILENT_MS = 10_000;

/**
 * One blog, live while it is being written. The query cache holds the saved blog; while a run is
 * active, streamed state is layered on top and written back when the run ends.
 * Mount this per blog id (key the page by id) so state never leaks between blogs.
 */
export function useBlogRun(id: string) {
  const client = useQueryClient();
  const key = useBlogKey(id);
  const [workspace] = key;
  const invalidate = useInvalidateBlogs();
  const [run, setRun] = useState<RunState | null>(null);
  const [connection, setConnection] = useState<StreamStatus>("connecting");

  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.get(id, signal),
    // A slow safety net for networks that buffer or block event streams.
    refetchInterval: (q) => (q.state.data && isActive(q.state.data.status) ? 15_000 : false),
  });
  const active = !!query.data && isActive(query.data.status);
  const catchUp = useRef<(blog: Blog) => void>(null);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const detailKey = [workspace, "blogs", "detail", id];
    let state = initRun(client.getQueryData<Blog>(detailKey)!);
    let queue: RunEvent[] = [];
    let frame = 0;
    let timer = 0;
    let drawn = 0;

    // Several writers can send many deltas per frame. They are applied together, just before a paint.
    const flush = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      frame = timer = 0;
      const now = Date.now();
      drawn = now;
      state = queue.reduce((current, event) => reduceRun(current, event, now), state);
      queue = [];
      setRun(state);
    };

    const schedule = () => {
      if (frame || timer) return;
      const wait = drawn + DRAW_MS - Date.now();
      const draw = () => {
        timer = 0;
        frame = requestAnimationFrame(flush);
      };
      if (wait > 0) timer = window.setTimeout(draw, wait);
      else draw();
    };

    // When another server instance owns the run, the stream is silent between its first event and its
    // last. The slow poll then keeps the page moving.
    catchUp.current = (polled) => {
      if (Date.now() - state.heard < SILENT_MS || !isActive(polled.status)) return;
      queue.push({ type: "snapshot", data: polled });
      schedule();
    };

    followRun(id, {
      signal: controller.signal,
      onStatus: setConnection,
      onEvent(event) {
        queue.push(event);
        if (!isTerminal(event)) {
          schedule();
          return;
        }
        flush();
        client.setQueryData(detailKey, state.blog);
        invalidate();
        if (event.type === "done") toast("Blog ready", "success");
        // "failed" and "cancelled" carry no blog, so fetch the final timings and partial text.
        else void client.invalidateQueries({ queryKey: detailKey });
      },
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      toast(errorMessage(error), "error");
      void client.invalidateQueries({ queryKey: detailKey });
    });

    return () => {
      catchUp.current = null;
      controller.abort();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
    // `invalidate` is rebuilt each render but only closes over the workspace and client.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, id, workspace, client]);

  useEffect(() => {
    if (query.data) catchUp.current?.(query.data);
  }, [query.data]);

  const live = active ? run : null;
  return {
    query,
    active,
    blog: live && isActive(live.blog.status) ? live.blog : query.data,
    hot: live?.hot ?? {},
    log: run?.log ?? [],
    heard: live?.heard ?? null,
    connection,
  };
}
