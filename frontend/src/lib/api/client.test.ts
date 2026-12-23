import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { apiError, server, url } from "@/test/server";
import { getWorkspaceId, isWorkspaceId } from "../workspace";
import { api, filenameFrom } from "./blogs";
import type { ApiError } from "./client";
import { isAbort, resolveAsset } from "./client";

const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error as ApiError);

describe("API client", () => {
  it("sends the workspace id and reads the error envelope", async () => {
    server.use(
      http.post(url("/blogs"), ({ request }) => {
        expect(request.headers.get("X-Workspace-Id")).toBe(getWorkspaceId());
        return apiError(422, "validation_error", "Check the fields.", { topic: "Too short" });
      }),
    );
    expect(isWorkspaceId(getWorkspaceId())).toBe(true);
    expect(await failure(api.create({ topic: "x" }))).toMatchObject({ status: 422, code: "validation_error", message: "Check the fields.", fields: { topic: "Too short" }, unreachable: false });
  });

  it("reads Retry-After", async () => {
    server.use(http.post(url("/blogs"), () => HttpResponse.json({ error: { code: "rate_limited", message: "Slow down", fields: null } }, { status: 429, headers: { "Retry-After": "90" } })));
    expect(await failure(api.create({ topic: "abc" }))).toMatchObject({ code: "rate_limited", retryAfter: 90 });
  });

  it("tells a sleeping host apart from a real provider error", async () => {
    server.use(http.get(url("/stats"), () => new HttpResponse("<html>Bad gateway</html>", { status: 502 })));
    expect((await failure(api.stats()))?.unreachable).toBe(true);
    server.use(http.get(url("/stats"), () => apiError(502, "provider_error", "The model failed")));
    expect((await failure(api.stats()))?.unreachable).toBe(false);
    server.use(http.get(url("/stats"), () => HttpResponse.error()));
    expect((await failure(api.stats()))?.unreachable).toBe(true);
  });

  it("passes an abort through unchanged", async () => {
    server.use(http.get(url("/stats"), () => HttpResponse.json({})));
    const controller = new AbortController();
    controller.abort();
    expect(isAbort(await failure(api.stats(controller.signal)))).toBe(true);
  });

  it("resolves image addresses against the API", () => {
    expect(resolveAsset("/api/v1/images/abc")).toBe("http://api.test/api/v1/images/abc");
    expect(resolveAsset("https://cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png");
  });

  it("reads download names", () => {
    expect(filenameFrom('attachment; filename="a b.md"')).toBe("a b.md");
    expect(filenameFrom("attachment; filename=x.md; filename*=UTF-8''caf%C3%A9.md")).toBe("café.md");
    expect(filenameFrom(null)).toBeNull();
  });
});
