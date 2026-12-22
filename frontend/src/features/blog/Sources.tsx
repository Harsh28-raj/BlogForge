import { ExternalLink } from "lucide-react";
import * as m from "motion/react-m";
import type { Evidence } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { SPRING, STAGGER } from "@/lib/motion";
import { hostname, safeHref, shortDate } from "@/lib/format";

export function SourceList({ evidence, compact = false, arriving = false }: { evidence: Evidence[]; compact?: boolean; arriving?: boolean }) {
  return (
    <ol className={cx("mt-2 divide-y divide-line border-y border-line text-[0.9375rem]", compact && "tray overflow-x-clip")}>
      {evidence.map((item, i) => {
        const href = safeHref(item.url);
        return (
          <m.li
            key={`${item.url}-${i}`}
            className="py-3"
            initial={arriving ? { opacity: 0, x: 120 } : false}
            animate={{ opacity: 1, x: 0 }}
            transition={{ ...SPRING.slide, delay: Math.min(i, 10) * STAGGER.sort }}
          >
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium underline decoration-control underline-offset-3 hover:decoration-current">
                {item.title || href}
                <ExternalLink aria-hidden className="ml-1 inline size-3.5 align-[-2px]" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              <span className="font-medium">{item.title}</span>
            )}
            <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-lead">
              <span>{item.source || hostname(item.url)}</span>
              {item.published_at && <span>{shortDate(item.published_at)}</span>}
            </p>
            {!compact && item.snippet && <p className="mt-1.5 line-clamp-4 text-sm text-lead">{item.snippet}</p>}
          </m.li>
        );
      })}
    </ol>
  );
}
