import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { resolveAsset } from "@/lib/api/client";
import type { Blog } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { plural, shortDate } from "@/lib/format";
import { DUR } from "@/lib/motion";
import { headings, splitTitle } from "@/lib/markdown";
import { CARRY, canTransition, headingName, imageName } from "@/lib/view-transition";
import { Markdown } from "./Markdown";
import { SidePanel } from "./SidePanel";

const COLUMNS = "print-plain grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[12.5rem_minmax(0,1fr)_21rem]";

interface SheetProps {
  title: string;
  cover: string | null;
  className?: string;
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}
function Sheet({ title, cover, className, ref, children }: SheetProps) {
  return (
    <article
      ref={ref}
      data-article
      className={cx("print-plain min-w-0 border border-line bg-sheet px-4 py-8 sm:px-8 md:px-12 md:py-14", className)}
      style={{ viewTransitionName: CARRY.sheet }}
    >
      <div className="print-plain mx-auto max-w-[68ch]">
        <ArticleCover url={cover} />
        <h1
          dir="auto"
          style={{ viewTransitionName: CARRY.title }}
          className="w-fit max-w-full wrap-anywhere font-display text-[2.125rem] leading-[1.1] font-semibold tracking-[-0.01em] md:text-5xl md:leading-[1.08]"
        >
          {title}
        </h1>
        {children}
      </div>
    </article>
  );
}

/** The same page with its text still to come. */
export function ArticleFrame({ title, cover, children }: { title: string; cover: string | null; children: ReactNode }) {
  return (
    <div className={COLUMNS}>
      <div className="max-xl:hidden" />
      <Sheet title={title} cover={cover}>
        {children}
      </Sheet>
    </div>
  );
}

export function ArticleView({ blog, arriving }: { blog: Blog; /** The run that made it has just finished on this screen. */ arriving: boolean }) {
  const { body } = useMemo(() => splitTitle(blog.markdown), [blog.markdown]);
  const contents = useMemo(() => headings(body).filter((h) => h.depth === 2 || h.depth === 3), [body]);
  const article = useRef<HTMLElement>(null);

  // For the length of the transition, headings and figures take the names of the slugs they were
  // cast from. A layout effect runs before the browser photographs the new page.
  useLayoutEffect(() => {
    if (!arriving) return;
    const named: HTMLElement[] = [];
    const name = (element: HTMLElement, value: string, kind?: string) => {
      element.style.viewTransitionName = value;
      if (kind) element.style.setProperty("view-transition-class", kind);
      named.push(element);
    };
    article.current?.querySelectorAll<HTMLElement>(".article h2").forEach((heading, i) => {
      heading.style.width = "fit-content";
      name(heading, headingName(i), "slug-heading");
    });
    for (const { id } of blog.images) {
      const image = article.current?.querySelector<HTMLElement>(`.article img[src$="${CSS.escape(id)}"]`);
      if (image) name(image, imageName(id));
    }
    const release = () =>
      named.forEach((element) => {
        element.style.removeProperty("view-transition-name");
        element.style.removeProperty("view-transition-class");
        element.style.removeProperty("width");
      });
    const timer = setTimeout(release, DUR.become * 2000);
    return () => {
      clearTimeout(timer);
      release();
    };
    // Only on arrival: later edits must not name anything.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arriving]);

  return (
    <>
      <ReadingProgress target={article} />
      <div className={COLUMNS}>
        <nav aria-label="Contents" className="no-print max-xl:hidden">
          <div className="sticky top-22 max-h-[calc(100dvh-7rem)] overflow-y-auto">
            <h2 className="font-semibold">Contents</h2>
            <Contents items={contents} />
          </div>
        </nav>
        <Sheet ref={article} title={blog.title} cover={blog.cover_url} className={cx(arriving && !canTransition() && "set-text")}>
            <p className="mt-5 flex flex-wrap gap-x-5 gap-y-1 border-b border-line pb-5 text-[0.9375rem] text-lead">
              <span>{shortDate(blog.created_at)}</span>
              <span>{blog.reading_minutes} min read</span>
              <span>{plural(blog.word_count, "word")}</span>
              {blog.evidence.length > 0 && <span>{plural(blog.evidence.length, "source")}</span>}
            </p>
            {contents.length > 2 && (
              <details className="no-print mt-5 border-b border-line pb-3 xl:hidden">
                <summary className="min-h-11 content-center font-semibold">Contents</summary>
                <Contents items={contents} />
              </details>
            )}
            <div className="mt-8">
              <Markdown>{body}</Markdown>
            </div>
        </Sheet>
        <aside aria-label="Blog details" className="no-print max-lg:hidden">
          <div className="sticky top-22 max-h-[calc(100dvh-7rem)] overflow-y-auto pr-1">
            <SidePanel blog={blog} />
          </div>
        </aside>
      </div>
    </>
  );
}

/** The first picture as a masthead. It is what carries over from the library, and the figure in the text keeps its caption. */
export function ArticleCover({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return null;
  return (
    <img
      src={resolveAsset(url)}
      alt=""
      className="no-print mb-8 aspect-[4/1] w-full rounded-metal bg-slug object-cover max-sm:aspect-[5/2]"
      style={{ viewTransitionName: CARRY.cover }}
      onError={() => setBroken(true)}
    />
  );
}

function Contents({ items }: { items: { id: string; text: string; depth: number }[] }) {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setCurrent(visible.target.id);
      },
      { rootMargin: "-80px 0px -70% 0px" },
    );
    for (const { id } of items) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [items]);

  return (
    <ul className="mt-2 text-[0.9375rem]">
      {items.map((item) => (
        <li key={item.id}>
          <a
            href={`#${item.id}`}
            aria-current={current === item.id ? "location" : undefined}
            className={cx(
              "block border-l-2 py-1.5 pr-2 leading-snug transition-colors duration-150 max-xl:py-2.5",
              item.depth === 3 ? "pl-6" : "pl-3",
              current === item.id ? "border-ink font-medium text-ink" : "border-line text-lead hover:text-ink",
            )}
          >
            {item.text}
          </a>
        </li>
      ))}
    </ul>
  );
}

function ReadingProgress({ target }: { target: React.RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const box = target.current?.getBoundingClientRect();
      if (!box || !bar.current) return;
      const distance = box.height - innerHeight;
      const done = distance > 0 ? Math.min(Math.max(-box.top / distance, 0), 1) : 0;
      bar.current.style.transform = `scaleX(${done})`;
    };
    const schedule = () => (frame ||= requestAnimationFrame(update));
    addEventListener("scroll", schedule, { passive: true });
    addEventListener("resize", schedule);
    update();
    return () => {
      removeEventListener("scroll", schedule);
      removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, [target]);
  return (
    <div aria-hidden className="no-print pointer-events-none fixed inset-x-0 top-0 z-30 h-1">
      <div ref={bar} className="h-full origin-left bg-ink" style={{ transform: "scaleX(0)" }} />
    </div>
  );
}
