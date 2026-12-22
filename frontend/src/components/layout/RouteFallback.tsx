import { Skeleton } from "@/components/ui/Status";

export function RouteFallback() {
  return (
    <div className="late mx-auto max-w-5xl px-4 py-24" role="status">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="mt-6 h-40" />
    </div>
  );
}
