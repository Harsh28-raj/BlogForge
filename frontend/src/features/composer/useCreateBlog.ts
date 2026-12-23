import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api } from "@/lib/api/blogs";
import { ApiError } from "@/lib/api/client";
import { useInvalidateBlogs } from "@/lib/api/queries";
import type { CreateBlog } from "@/lib/api/types";
import { canTransition } from "@/lib/view-transition";
import { getWorkspaceId } from "@/lib/workspace";

const WAKE_LIMIT = 90_000;

/**
 * Starting a run is not safe to repeat, so it is never retried blindly. A harmless health check
 * wakes a sleeping server first.
 */
async function waitForServer() {
  const deadline = Date.now() + WAKE_LIMIT;
  for (;;) {
    try {
      await api.health();
      return;
    } catch (error) {
      if (!(error instanceof ApiError && error.unreachable) || Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }
}

export function useCreateBlog() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const invalidate = useInvalidateBlogs();
  return useMutation({
    mutationFn: async (input: CreateBlog) => {
      await waitForServer();
      return api.create(input);
    },
    onSuccess: (blog) => {
      client.setQueryData([getWorkspaceId(), "blogs", "detail", blog.id], blog);
      invalidate();
      // The topic field and the first slug share a name, so one turns into the other.
      void navigate(`/app/blogs/${blog.id}`, { viewTransition: canTransition() });
    },
  });
}
