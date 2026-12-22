import { Activity, useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardCopy, PanelRight, PenLine, RotateCcw, Sparkles, Square, Star, Trash2 } from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { DemoTag, ErrorState, Skeleton, StatusBadge } from "@/components/ui/Status";
import { api } from "@/lib/api/blogs";
import { ApiError, errorMessage } from "@/lib/api/client";
import { useBlogKey, useCachedSummary, useDeleteBlog, useFavorite, useFreshBlog, useInvalidateBlogs } from "@/lib/api/queries";
import type { Blog, BlogSummary, Section } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { useKeepFocus } from "@/lib/focus";
import { STAGE_DOING } from "@/lib/labels";
import { splitTitle } from "@/lib/markdown";
import { DUR } from "@/lib/motion";
import { usePageTitle } from "@/lib/page";
import { currentStage } from "@/lib/run-state";
import { toast } from "@/lib/toast";
import { canTransition, transition } from "@/lib/view-transition";
import { composerLink } from "../composer/topic";
import { ArticleFrame, ArticleView } from "./ArticleView";
import { CastingView } from "./CastingView";
import { copyText } from "./copy";
import { Editor } from "./Editor";
import { ExportMenu } from "./ExportMenu";
import { Markdown } from "./Markdown";
import { RefineDialog } from "./RefineDialog";
import { SidePanel } from "./SidePanel";
import { Elapsed, Quiet } from "./StageRail";
import { useBlogRun } from "./useBlogRun";

export function BlogPage() {
  const { id = "" } = useParams();
  const [workspace] = useBlogKey(id);
  // A new key drops the previous blog's stream and local state.
  return <BlogScreen key={`${workspace}/${id}`} id={id} />;
}

function BlogScreen({ id }: { id: string }) {
  const { query, blog, active, hot, log, heard, connection } = useBlogRun(id);
  const summary = useCachedSummary(id);
  const [params, setParams] = useSearchParams();
  const editing = params.get("edit") === "1" && blog?.status === "completed";
  const stage = blog && active ? currentStage(blog) : null;
  const phase = useCompletion(active, blog?.status === "completed");
  const finished = blog?.status === "completed";
  const settled = phase === "rest" || phase === "arrived";
  const stopped = blog?.status === "failed" || blog?.status === "cancelled";
  // Held here so that it outlives the casting view: a run may finish while someone is still reading a section.
  const [reading, setReading] = useState<Section | null>(null);
  const [wasEditing, setWasEditing] = useState(editing);
  if (editing && !wasEditing) setWasEditing(true);
  useKeepFocus(
    !blog ? "loading" : editing ? "editing" : finished && settled ? "article" : stopped ? "stopped" : "casting",
    editing ? undefined : stopped ? "#stopped" : finished && wasEditing ? "[data-edit]" : undefined,
  );
  usePageTitle(blog && (active ? `Writing: ${blog.title || blog.topic}` : blog.title || blog.topic));

  // A blog deleted elsewhere is gone, whatever the cache remembers. Unsaved text in the editor is kept in reach.
  const missing = query.error instanceof ApiError && query.error.status === 404;
  if (!blog || (missing && !editing)) {
    if (query.isError) {
      return (
        <div className="max-w-3xl px-4 pt-12 md:px-8">
          <h1 className="sr-only">Blog</h1>
          <ErrorState
            title={missing ? "This blog is not in your workspace" : "The blog did not load"}
            message={
              missing
                ? "It may have been deleted, or it belongs to another workspace. If you wrote it on another device, paste that device's workspace id in settings."
                : errorMessage(query.error)
            }
            action={
              <>
                {!missing && <Button onClick={() => void query.refetch()}>Try again</Button>}
                <ButtonLink to="/app">Open library</ButtonLink>
                {missing && <ButtonLink to="/app/settings">Open settings</ButtonLink>}
              </>
            }
          />
        </div>
      );
    }
    return <Loading summary={summary} />;
  }

  const edit = (on: boolean) => setParams(on ? { edit: "1" } : {}, { preventScrollReset: !on });
  if (editing)
    return (
      <div className="px-4 md:px-8">
        <Editor blog={blog} onClose={() => edit(false)} />
      </div>
    );

  return (
    <div className="print-plain px-4 md:px-8">
      <Toolbar blog={blog} active={active} stamped={phase !== "rest"} opening={finished && !settled} onEdit={() => edit(true)} />
      {/* The one live region of a run: stages only, never the text being written. */}
      <p role="status" className="sr-only">
        {active && (stage ? STAGE_DOING[stage] : "Waiting to start")}
      </p>
      {active && connection === "reconnecting" && (
        <p role="status" className="mb-5 border-l-4 border-control bg-sheet px-4 py-3">
          The live view lost its connection and is reconnecting. The run continues on the server.
        </p>
      )}
      {active && connection === "live" && heard !== null && <Quiet since={heard} />}
      {stopped && <Stopped blog={blog} />}
      {/* While the last slug cools the article is already laid out, unseen, so the change itself is instant. */}
      {finished && (
        <Activity mode={settled ? "visible" : "hidden"}>
          <ArticleView blog={blog} arriving={phase === "arrived"} />
        </Activity>
      )}
      {!(finished && settled) && (
        <CastingView blog={blog} hot={hot} log={log} running={active} unlocked={phase === "unlocking"} onRead={setReading} />
      )}
      <Dialog open={!!reading} onClose={() => setReading(null)} title={reading?.title ?? "Section"} className="max-w-3xl">
        <div className="overflow-y-auto p-5 md:p-8">{reading && <Markdown>{withoutHeading(reading.markdown)}</Markdown>}</div>
      </Dialog>
    </div>
  );
}

/** The dialog already shows the title. */
const withoutHeading = (markdown: string) => splitTitle(markdown.replace(/^\s*##\s/, "# ")).body;

/** From the library the title and cover are already known, so they can take their place while the text loads. */
function Loading({ summary }: { summary: BlogSummary | undefined }) {
  return (
    <div className={cx("px-4 md:px-8", !summary && "late")} role="status">
      <span className="sr-only">Loading blog</span>
      <div className="flex h-19 items-center">
        <Skeleton className="h-7 w-60" />
      </div>
      {summary?.status === "completed" ? (
        <ArticleFrame title={summary.title || summary.topic} cover={summary.cover_url}>
          <Skeleton className="mt-6 h-5 w-3/4" />
          <Skeleton className="mt-10 h-60" />
        </ArticleFrame>
      ) : (
        <Skeleton className="h-[60dvh]" />
      )}
    </div>
  );
}

type Phase = "rest" | "casting" | "unlocking" | "arrived";
/** Lets the last slug cool before the frame opens. */
const LAST_LOOK = 0.45;

/**
 * The moment a watched run finishes: the frame unlocks, then the slugs become the article in place.
 * A blog that was already finished when opened stays at rest, so this plays once per run.
 */
function useCompletion(active: boolean, finished: boolean): Phase {
  const [phase, setPhase] = useState<Phase>("rest");
  if (active && phase !== "casting") setPhase("casting");
  const watched = phase === "casting" || phase === "unlocking";

  useEffect(() => {
    if (!finished || !watched) return;
    // An open dialog is what the person is looking at. Behind it the article just takes its place.
    if (!canTransition() || document.querySelector("dialog[open]")) {
      const timer = setTimeout(() => setPhase("arrived"));
      return () => clearTimeout(timer);
    }
    let finish = () => {};
    const path = location.pathname;
    const open = setTimeout(() => setPhase("unlocking"), LAST_LOOK * 1000);
    const become = setTimeout(() => (finish = transition("become", () => setPhase("arrived"))), (LAST_LOOK + DUR.unlock) * 1000);
    return () => {
      clearTimeout(open);
      clearTimeout(become);
      // This cleanup also runs when `watched` turns false, which is the moment itself. Only leaving
      // the page cuts it short, so the next screen is never held up.
      if (location.pathname !== path) finish();
    };
  }, [finished, watched]);
  return phase;
}

function Toolbar({ blog, active, stamped, opening, onEdit }: { blog: Blog; active: boolean; stamped: boolean; opening: boolean; onEdit: () => void }) {
  const client = useQueryClient();
  const key = useBlogKey(blog.id);
  const navigate = useNavigate();
  const invalidate = useInvalidateBlogs();
  const favorite = useFavorite();
  const remove = useDeleteBlog();
  const [dialog, setDialog] = useState<"delete" | "stop" | "refine" | "details" | null>(null);
  const close = () => setDialog(null);
  const finished = blog.status === "completed";
  const stage = currentStage(blog);
  const startedAt = blog.stages.find((s) => s.started_at)?.started_at;

  const stop = useMutation({
    mutationFn: () => api.cancel(blog.id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: key });
      invalidate();
    },
    onError: (error) => {
      // 409 means it finished first, which the stream is about to report.
      if (!(error instanceof ApiError && error.code === "conflict")) toast(errorMessage(error), "error");
    },
    onSettled: close,
  });

  return (
    <div className="no-print flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
      {/* 12 on phones leaves room for the status and the sample label on two lines. */}
      <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 max-sm:min-h-12 max-sm:flex-1">
        <span key={blog.status} className={cx("inline-flex", stamped && "stamp")}>
          <StatusBadge status={blog.status} />
        </span>
        {blog.demo && <DemoTag />}
      </div>
      {/* Below lg this is a row of its own with a fixed height: stage names differ in length and must not move the page. */}
      {(active || opening) && (
        <p className="flex min-w-0 gap-3 text-[0.9375rem] max-lg:order-last max-lg:h-6 max-lg:w-full">
          <span className="truncate">{opening ? "Opening the article" : stage ? STAGE_DOING[stage] : "Waiting for a free writer"}</span>
          {active && startedAt && (
            <span className="shrink-0 text-lead">
              <Elapsed since={startedAt} />
            </span>
          )}
        </p>
      )}
      <div className="ml-auto flex items-center gap-2 max-sm:order-last max-sm:ml-0 max-sm:w-full max-sm:empty:hidden max-lg:[&_button]:px-3 max-lg:[&_svg]:hidden">
        {active && (
          <Button onClick={() => setDialog("stop")} busy={stop.isPending}>
            <Square aria-hidden className="size-4" />
            Stop
          </Button>
        )}
        {finished && (
          <>
            <Button data-edit onClick={onEdit}>
              <PenLine aria-hidden className="size-4" />
              Edit
            </Button>
            <Button onClick={() => setDialog("refine")}>
              <Sparkles aria-hidden className="size-4" />
              Refine
            </Button>
            <ExportMenu blog={blog} />
            <Button className="lg:hidden" onClick={() => setDialog("details")}>
              <PanelRight aria-hidden className="size-4" />
              Details
            </Button>
          </>
        )}
      </div>
      <div className="flex items-center max-sm:-mr-3 max-sm:self-start">
        <Button
          variant="ghost"
          icon
          aria-pressed={blog.favorite}
          aria-label="Favourite"
          title="Favourite"
          onClick={() => favorite.mutate({ id: blog.id, favorite: !blog.favorite })}
        >
          <Star aria-hidden className={cx("size-5", blog.favorite && "fill-current")} />
        </Button>
        <Button variant="ghost" icon aria-label="Delete blog" title="Delete blog" onClick={() => setDialog("delete")}>
          <Trash2 aria-hidden className="size-5" />
        </Button>
      </div>

      <ConfirmDialog
        open={dialog === "stop" && active}
        title="Stop writing?"
        body="Sections that are already finished stay here. You can start the run again later, from the beginning."
        confirmLabel="Stop writing"
        cancelLabel="Keep writing"
        busy={stop.isPending}
        onConfirm={() => stop.mutate()}
        onClose={close}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        title="Delete this blog?"
        body={`It will be deleted with its images and sources. ${active ? "The run will be stopped. " : ""}This cannot be undone.`}
        confirmLabel="Delete blog"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(blog.id, { onSuccess: () => void navigate("/app", { replace: true }), onError: close })}
        onClose={close}
      />
      {dialog === "refine" && <RefineDialog blog={blog} onClose={close} />}
      <Dialog open={dialog === "details"} onClose={close} title="Details" side="right" className="!max-w-md">
        <div className="flex-1 overflow-y-auto p-5">
          <SidePanel blog={blog} />
        </div>
      </Dialog>
    </div>
  );
}

function Stopped({ blog }: { blog: Blog }) {
  const client = useQueryClient();
  const key = useBlogKey(blog.id);
  const invalidate = useInvalidateBlogs();
  const fresh = useFreshBlog(blog.id);
  const retry = useMutation({
    mutationFn: async () => {
      try {
        return await api.retry(blog.id);
      } catch (error) {
        // Another tab was first. Join its run instead of reporting a problem.
        if (!(error instanceof ApiError && error.code === "conflict")) throw error;
        const current = await fresh();
        if (current.status === "failed" || current.status === "cancelled") throw error;
        return current;
      }
    },
    onSuccess: (started) => {
      client.setQueryData(key, started);
      invalidate();
    },
  });
  const written = blog.sections.filter((s) => s.markdown.trim());
  const failed = blog.status === "failed";

  return (
    <section aria-label={failed ? "Run failed" : "Run stopped"} className={cx("mb-6 border-l-4 bg-sheet p-5", failed ? "border-danger" : "border-control")}>
      <h2 id="stopped" className="text-lg font-semibold">{failed ? "This run did not finish" : "You stopped this run"}</h2>
      <p className="mt-1 max-w-[65ch] text-lead">
        {failed && `${blog.error?.message ?? "The server did not say why."} `}
        {written.length > 0
          ? "What was written so far is below. Writing it again starts from the beginning and replaces it."
          : "Nothing was written yet. You can start it again with the same options."}
      </p>
      {retry.isError && (
        <p role="alert" className="mt-2 font-medium text-danger">
          {errorMessage(retry.error)}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="primary" busy={retry.isPending} onClick={() => retry.mutate()}>
          <RotateCcw aria-hidden className="size-4" />
          Write it again
        </Button>
        {written.length > 0 && (
          <Button onClick={() => void copyText(written.map((s) => s.markdown.trim()).join("\n\n"), "Written sections copied")}>
            <ClipboardCopy aria-hidden className="size-4" />
            Copy what was written
          </Button>
        )}
        <ButtonLink to={composerLink(blog.input)} variant="ghost">
          Change the options
        </ButtonLink>
      </div>
    </section>
  );
}
