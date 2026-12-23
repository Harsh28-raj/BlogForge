import { QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InfiniteData, QueryKey } from "@tanstack/react-query";
import { useStore } from "../store";
import { toast } from "../toast";
import { workspaceStore } from "../workspace";
import { api, PAGE_SIZE } from "./blogs";
import type { ListFilters } from "./blogs";
import { ApiError, errorMessage } from "./client";
import type { Blog, BlogList, BlogSummary } from "./types";

export const isActive = (status: BlogSummary["status"]) => status === "queued" || status === "running";

/** A sleeping free-tier server can need a minute, so "no answer" is retried for longer than a real error. */
const WAKE_ATTEMPTS = 25;
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        retry: (count, error) => error instanceof ApiError && (error.unreachable ? count < WAKE_ATTEMPTS : error.status >= 500 && count < 2),
        retryDelay: (attempt) => Math.min(1000 * 1.5 ** attempt, 3000),
      },
    },
  });

/** Keys start with the workspace so switching workspace can never show the old one's data. */
const useWorkspaceKey = () => useStore(workspaceStore);

export const useConfig = () =>
  useQuery({ queryKey: ["config"], queryFn: ({ signal }) => api.config(signal), staleTime: 5 * 60_000 });

export function useBlogs(filters: ListFilters) {
  const ws = useWorkspaceKey();
  return useInfiniteQuery({
    queryKey: [ws, "blogs", "list", filters],
    queryFn: ({ pageParam, signal }) => api.list(filters, pageParam, PAGE_SIZE, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.offset + last.items.length < last.total && last.items.length > 0 ? last.offset + last.items.length : undefined),
    placeholderData: (previous) => previous,
    refetchInterval: (query) => (query.state.data?.pages.some((p) => p.items.some((b) => isActive(b.status))) ? 4000 : false),
  });
}

export function useRecentBlogs(q: string, enabled: boolean) {
  const ws = useWorkspaceKey();
  return useQuery({
    queryKey: [ws, "blogs", "recent", q],
    queryFn: ({ signal }) => api.list({ q }, 0, 6, signal),
    enabled,
    placeholderData: (previous) => previous,
  });
}

export const useStats = () => {
  const ws = useWorkspaceKey();
  return useQuery({ queryKey: [ws, "stats"], queryFn: ({ signal }) => api.stats(signal) });
};

export const useBlogKey = (id: string) => [useWorkspaceKey(), "blogs", "detail", id] as const;

/** Asks the server for the current blog, past any cache, and shows it everywhere. */
export function useFreshBlog(id: string) {
  const client = useQueryClient();
  const queryKey = useBlogKey(id);
  return () => client.fetchQuery({ queryKey, queryFn: ({ signal }) => api.get(id, signal), staleTime: 0 });
}

/** Loads a blog when a pointer or the keyboard reaches its link, so that opening it can be seamless. */
export function usePrefetchBlog(id: string) {
  const client = useQueryClient();
  const queryKey = useBlogKey(id);
  return () => void client.prefetchQuery({ queryKey, queryFn: ({ signal }) => api.get(id, signal), retry: false });
}

/** What the library already knows about a blog whose full text is still on its way. */
export function useCachedSummary(id: string) {
  const client = useQueryClient();
  const ws = useWorkspaceKey();
  return client
    .getQueriesData<InfiniteData<BlogList>>({ queryKey: [ws, "blogs", "list"] })
    .flatMap(([, data]) => data?.pages.flatMap((page) => page.items) ?? [])
    .find((blog) => blog.id === id);
}

/** Writes one blog's new summary into every cached list, so a star or title changes everywhere at once. */
export function patchLists(client: QueryClient, id: string, patch: Partial<BlogSummary>) {
  client.setQueriesData<InfiniteData<BlogList>>({ predicate: (q) => isListKey(q.queryKey) }, (data) =>
    data && {
      ...data,
      pages: data.pages.map((page) => ({ ...page, items: page.items.map((b) => (b.id === id ? { ...b, ...patch } : b)) })),
    },
  );
}
const isListKey = (key: QueryKey) => key[1] === "blogs" && key[2] === "list";

export function useInvalidateBlogs() {
  const client = useQueryClient();
  const ws = useWorkspaceKey();
  return () => {
    void client.invalidateQueries({ queryKey: [ws, "blogs", "list"] });
    void client.invalidateQueries({ queryKey: [ws, "blogs", "recent"] });
    void client.invalidateQueries({ queryKey: [ws, "stats"] });
  };
}

export function useFavorite() {
  const client = useQueryClient();
  const ws = useWorkspaceKey();
  const invalidate = useInvalidateBlogs();
  const apply = (id: string, favorite: boolean) => {
    patchLists(client, id, { favorite });
    client.setQueryData<Blog>([ws, "blogs", "detail", id], (blog) => blog && { ...blog, favorite });
  };
  return useMutation({
    mutationFn: ({ id, favorite }: { id: string; favorite: boolean }) => api.update(id, { favorite }),
    onMutate: ({ id, favorite }) => apply(id, favorite),
    onError: (error, { id, favorite }) => {
      apply(id, !favorite);
      toast(errorMessage(error), "error");
    },
    onSettled: invalidate,
  });
}

export function useDeleteBlog() {
  const client = useQueryClient();
  const ws = useWorkspaceKey();
  const invalidate = useInvalidateBlogs();
  return useMutation({
    mutationFn: (id: string) => api.remove(id),
    onSuccess: (_, id) => {
      client.removeQueries({ queryKey: [ws, "blogs", "detail", id] });
      invalidate();
      toast("Blog deleted", "success");
    },
    onError: (error) => toast(errorMessage(error), "error"),
  });
}
