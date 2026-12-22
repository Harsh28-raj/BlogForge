import { useEffect, useState } from "react";
import { LoaderCircle, ServerOff } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { API_ORIGIN } from "@/lib/api/client";
import { useConfig } from "@/lib/api/queries";

/** Free hosting puts an idle server to sleep. Say so, instead of leaving a spinner or a bare error. */
export function ServerNotice() {
  const { isPending, isError, isFetching, refetch, failureCount } = useConfig();
  const [slow, setSlow] = useState(false);
  const waiting = isPending && isFetching;

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), 2500);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [waiting]);

  const waking = waiting && (slow || failureCount > 0);
  return (
    <div
      role="status"
      // Over the page, not in it: it comes and goes by itself and must not move what someone is reading.
      className="no-print fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-3 z-40 max-w-[calc(100vw-1.5rem)] md:bottom-6 md:left-6 md:max-w-lg"
    >
      {waking && (
        <p className="flex items-center gap-3 rounded-control border border-line bg-sheet px-4 py-3 text-[0.9375rem] shadow-(--shadow)">
          <LoaderCircle aria-hidden className="size-5 shrink-0 animate-spin" />
          <span>The server is waking up. On free hosting this can take up to a minute after a quiet spell. This page will continue by itself.</span>
        </p>
      )}
      {isError && !isFetching && (
        <div className="flex flex-wrap items-center gap-3 rounded-control border border-danger bg-sheet px-4 py-3 text-[0.9375rem] shadow-(--shadow)">
          <ServerOff aria-hidden className="size-5 shrink-0 text-danger" />
          <span className="flex-1 basis-60">
            No answer from the server at <span className="break-all">{API_ORIGIN}</span>. Check that it is running and allows this site.
          </span>
          <Button onClick={() => void refetch()}>Try again</Button>
        </div>
      )}
    </div>
  );
}
