import { useEffect, useRef, useState } from "react";
import { Star, Search, Trash2 } from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { Link, useSearchParams, useViewTransitionState } from "react-router";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { inputClass } from "@/components/ui/Field";
import { Marker } from "@/components/ui/Marker";
import { DemoTag, EmptyState, ErrorState, Skeleton, StatusBadge } from "@/components/ui/Status";
import { errorMessage, resolveAsset } from "@/lib/api/client";
import { isActive, useBlogs, useDeleteBlog, useFavorite, usePrefetchBlog } from "@/lib/api/queries";
import type { BlogSummary, Status } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { plural, relativeTime } from "@/lib/format";
import { STAGE_DOING, kindLabel } from "@/lib/labels";
import { DUR, EASE, SPRING } from "@/lib/motion";
import { usePageTitle } from "@/lib/page";
import { CARRY } from "@/lib/view-transition";

const FILTERS: { value: Status | "active" | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "completed", label: "Ready" },
  { value: "active", label: "Writing" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Stopped" },
];

export function Library() {
  usePageTitle("Library");
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const status = FILTERS.find((f) => f.value === params.get("status"))?.value ?? "";
  const favorite = params.get("favorite") === "true";
  const filtered = !!(q || status || favorite);
  const blogs = useBlogs({ q, status, favorite });
  const remove = useDeleteBlog();
  const [doomed, setDoomed] = useState<BlogSummary | null>(null);
  const items = blogs.data?.pages.flatMap((page) => page.items) ?? [];
  const total = blogs.data?.pages[0]?.total ?? 0;

  function update(key: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  }

  return (
    <div className="px-4 pt-8 md:px-8 md:pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-4xl font-semibold md:text-5xl">Library</h1>
        <p role="status" className="text-lead">
          {blogs.data && (filtered ? `${plural(total, "blog")} found` : plural(total, "blog"))}
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-x-12 gap-y-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <search className="lg:sticky lg:top-6 lg:self-start">
          <SearchBox value={q} onChange={(value) => update("q", value)} />
          <div className="mt-4 flex gap-1 overflow-x-auto max-lg:-mx-4 max-lg:px-4 max-lg:py-1 lg:flex-col" role="group" aria-label="Filter by status">
            {FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={status === filter.value}
                className={cx(
                  "relative isolate min-h-11 shrink-0 rounded-control px-3 text-left font-medium transition-colors duration-150",
                  status === filter.value ? "z-10 text-sheet" : "text-lead hover:bg-slug hover:text-ink",
                )}
                onClick={() => update("status", filter.value)}
              >
                {status === filter.value && <Marker id="library-status" className="inset-0 -z-10 rounded-control bg-ink" />}
                {filter.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={favorite}
              className={cx(
                "flex min-h-11 shrink-0 items-center gap-2 rounded-control px-3 font-medium transition-colors duration-150 lg:mt-3",
                favorite ? "bg-ink text-sheet" : "text-lead hover:bg-slug hover:text-ink",
              )}
              onClick={() => update("favorite", favorite ? "" : "true")}
            >
              <Star aria-hidden className={cx("size-4", favorite && "fill-current")} />
              Favourites
            </button>
          </div>
        </search>

        <div className="min-w-0 max-w-5xl">
          {blogs.isPending ? (
            <div role="status">
              <span className="sr-only">Loading your blogs</span>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="mb-4 h-44" />
              ))}
            </div>
          ) : blogs.isError && !blogs.data ? (
            <ErrorState
              title="The library did not load"
              message={errorMessage(blogs.error)}
              action={<Button onClick={() => void blogs.refetch()}>Try again</Button>}
            />
          ) : items.length === 0 ? (
            filtered ? (
              <EmptyState title="No blog matches" action={<Button onClick={() => setParams({}, { replace: true })}>Clear search and filters</Button>}>
                <p>Try fewer words, or look in all statuses.</p>
              </EmptyState>
            ) : (
              <EmptyState
                title="Nothing in the library yet"
                action={
                  <>
                    <ButtonLink to="/app/new" variant="primary">
                      Write blog
                    </ButtonLink>
                    <ButtonLink to="/app/settings">I have blogs on another device</ButtonLink>
                  </>
                }
              >
                <p>Give it a topic and watch each section being written. The finished blog is saved here with its sources, plan and images.</p>
              </EmptyState>
            )
          ) : (
            <>
              <ul className={cx("relative space-y-4 transition-opacity duration-150", blogs.isPlaceholderData && "opacity-60")}>
                {/* Rows already here on arrival stay still. Later ones are stamped in, and the rest make room. */}
                <AnimatePresence mode="popLayout" initial={false}>
                  {items.map((blog) => (
                    <m.li
                      key={blog.id}
                      layout="position"
                      initial={{ opacity: 0, scale: 1.05 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.97, transition: { duration: DUR.exit, ease: EASE.exit } }}
                      transition={{ layout: SPRING.shift, default: SPRING.stamp }}
                    >
                      <BlogRow blog={blog} onDelete={() => setDoomed(blog)} />
                    </m.li>
                  ))}
                </AnimatePresence>
              </ul>
              {blogs.hasNextPage && (
                <Button className="mt-6 w-full" busy={blogs.isFetchingNextPage} onClick={() => void blogs.fetchNextPage()}>
                  Show more ({total - items.length} left)
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={!!doomed}
        title="Delete this blog?"
        body={
          <p>
            <strong className="text-ink">{doomed?.title || doomed?.topic}</strong> will be deleted with its images and sources.{" "}
            {doomed && isActive(doomed.status) && "The run will be stopped. "}This cannot be undone.
          </p>
        }
        confirmLabel="Delete blog"
        busy={remove.isPending}
        onClose={() => setDoomed(null)}
        onConfirm={() => doomed && remove.mutate(doomed.id, { onSettled: () => setDoomed(null) })}
      />
    </div>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    if (text.trim() === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = text.trim();
      latest.current(sent.current);
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);
  // The URL can also change from outside, for example through "Clear search and filters".
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setText(value);
  }, [value]);
  return (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute top-3.5 left-3 size-4 text-lead" />
      <input type="search" aria-label="Search blogs" placeholder="Search" className={cx(inputClass, "pl-9")} value={text} onChange={(event) => setText(event.target.value)} />
    </div>
  );
}

function BlogRow({ blog, onDelete }: { blog: BlogSummary; onDelete: () => void }) {
  const favorite = useFavorite();
  const active = isActive(blog.status);
  const title = blog.title || blog.topic;
  const to = `/app/blogs/${blog.id}`;
  // Only the row that is being opened, or returned to, takes the names it shares with the article.
  const carried = useViewTransitionState(to);
  const prefetchBlog = usePrefetchBlog(blog.id);
  const prefetch = () => {
    prefetchBlog();
    void import("../blog/BlogPage").catch(() => {});
  };
  const facts = [
    blog.word_count > 0 && plural(blog.word_count, "word"),
    blog.reading_minutes > 0 && `${blog.reading_minutes} min read`,
    kindLabel(blog.blog_kind),
    relativeTime(blog.created_at),
  ].filter(Boolean);

  return (
    <article
      onPointerEnter={prefetch}
      onFocus={prefetch}
      className="group relative flex min-h-44 border border-line bg-sheet transition-colors duration-150 hover:border-control has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ink">
      <div className="flex min-w-0 flex-1 flex-col p-4 md:p-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <StatusBadge status={blog.status} />
          {blog.demo && <DemoTag />}
        </div>
        <h2
          className="mt-2 w-fit font-display text-[1.375rem] leading-tight font-semibold md:text-2xl"
          style={carried ? { viewTransitionName: CARRY.title } : undefined}
        >
          <Link to={to} viewTransition className="outline-none after:absolute after:inset-0">
            {title}
          </Link>
        </h2>
        <p className="mt-2 line-clamp-2 max-w-[68ch] text-[0.9375rem] text-lead">
          {active ? (blog.stage ? STAGE_DOING[blog.stage] : "Waiting for a free writer") : blog.excerpt || blog.topic}
        </p>
        <div className="mt-auto flex items-end justify-between gap-3 pt-3">
          <ul className="flex flex-wrap gap-x-5 gap-y-0.5 pb-2.5 text-sm text-lead">
            {blog.seo_score !== null && <li className="font-semibold text-ink">SEO {blog.seo_score} of 100</li>}
            {facts.map((fact) => (
              <li key={fact as string}>{fact}</li>
            ))}
          </ul>
          <div className="relative z-10 -mr-2 -mb-2 flex">
            <Button
              variant="ghost"
              icon
              aria-pressed={blog.favorite}
              aria-label={`Favourite ${title}`}
              onClick={() => favorite.mutate({ id: blog.id, favorite: !blog.favorite })}
            >
              <Star aria-hidden className={cx("size-5", blog.favorite && "fill-current")} />
            </Button>
            <Button variant="ghost" icon aria-label={`Delete ${title}`} onClick={onDelete}>
              <Trash2 aria-hidden className="size-5" />
            </Button>
          </div>
        </div>
      </div>
      <Cover blog={blog} title={title} active={active} carried={carried} />
    </article>
  );
}

function Cover({ blog, title, active, carried }: { blog: BlogSummary; title: string; active: boolean; carried: boolean }) {
  const [broken, setBroken] = useState(false);
  if (blog.cover_url && !broken)
    return (
      <img
        src={resolveAsset(blog.cover_url)}
        alt=""
        loading="lazy"
        decoding="async"
        width={256}
        height={176}
        style={carried ? { viewTransitionName: CARRY.cover } : undefined}
        className="w-28 shrink-0 border-l border-line bg-slug object-cover sm:w-52 lg:w-64"
        onError={() => setBroken(true)}
      />
    );
  // Without an image the cover is a sort: one letter on its block of metal, hot while the run is live.
  return (
    <div aria-hidden className="w-20 shrink-0 p-3 sm:w-52 lg:w-64">
      <div className="slug grid h-full place-items-center overflow-hidden" data-heat={active ? "hot" : "cold"}>
        <span className="font-display text-5xl font-semibold sm:text-8xl">{title.charAt(0).toUpperCase()}</span>
      </div>
    </div>
  );
}
