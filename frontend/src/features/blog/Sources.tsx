import { ExternalLink } from "lucide-react";
import type { Evidence } from "@/lib/api/types";
import { hostname, safeHref, shortDate } from "@/lib/format";

export function SourceList({ evidence, compact = false }: { evidence: Evidence[]; compact?: boolean }) {
  return (
    <ol className="mt-2 divide-y divide-line border-y border-line text-[0.9375rem]">
      {evidence.map((item, i) => {
        const href = safeHref(item.url);
        return (
          <li key={`${item.url}-${i}`} className="set-text py-3" style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}>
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
          </li>
        );
      })}
    </ol>
  );
}
