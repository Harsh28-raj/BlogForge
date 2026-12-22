import { request, requestJson } from "./client";
import type { Blog, BlogList, Config, CreateBlog, ExportFormat, Stats, Status } from "./types";

export interface ListFilters {
  q?: string;
  status?: Status | "";
  favorite?: boolean;
}
export const PAGE_SIZE = 20;

const id = encodeURIComponent;

export const api = {
  health: (signal?: AbortSignal) => requestJson<{ status: string; version: string }>("/health", { signal }),
  config: (signal?: AbortSignal) => requestJson<Config>("/config", { signal }),
  stats: (signal?: AbortSignal) => requestJson<Stats>("/stats", { signal }),
  list({ q, status, favorite }: ListFilters, offset = 0, limit = PAGE_SIZE, signal?: AbortSignal) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    if (favorite) params.set("favorite", "true");
    return requestJson<BlogList>(`/blogs?${params}`, { signal });
  },
  get: (blogId: string, signal?: AbortSignal) => requestJson<Blog>(`/blogs/${id(blogId)}`, { signal }),
  create: (input: CreateBlog) => requestJson<Blog>("/blogs", { method: "POST", body: input }),
  update: (blogId: string, patch: { title?: string; markdown?: string; favorite?: boolean }) =>
    requestJson<Blog>(`/blogs/${id(blogId)}`, { method: "PATCH", body: patch }),
  remove: async (blogId: string) => void (await request(`/blogs/${id(blogId)}`, { method: "DELETE" })),
  cancel: (blogId: string) => requestJson<Blog>(`/blogs/${id(blogId)}/cancel`, { method: "POST" }),
  retry: (blogId: string) => requestJson<Blog>(`/blogs/${id(blogId)}/retry`, { method: "POST" }),
  refine: (blogId: string, heading: string, instruction: string, signal?: AbortSignal) =>
    requestJson<{ markdown: string }>(`/blogs/${id(blogId)}/refine`, { method: "POST", body: { heading, instruction }, signal }),
  async export(blogId: string, format: ExportFormat, fallbackName: string) {
    const response = await request(`/blogs/${id(blogId)}/export?format=${format}`);
    return {
      blob: await response.blob(),
      filename: filenameFrom(response.headers.get("Content-Disposition")) ?? `${fallbackName}.${format}`,
    };
  },
};

export function filenameFrom(header: string | null): string | null {
  if (!header) return null;
  const extended = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (extended) {
    try {
      return decodeURIComponent(extended);
    } catch {
      /* Fall through to the plain parameter. */
    }
  }
  return /filename="?([^";]+)"?/i.exec(header)?.[1] ?? null;
}
