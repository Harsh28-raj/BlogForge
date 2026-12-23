import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { cx } from "@/lib/cx";
import { SparkField } from "@/lib/sparks";

/** A canvas laid over its positioned parent. The parent aims bursts through `fieldRef`. */
export function Sparks({ fieldRef, className }: { fieldRef: RefObject<SparkField | null>; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const created = new SparkField(canvas.current!);
    fieldRef.current = created;
    return () => {
      created.destroy();
      fieldRef.current = null;
    };
  }, [fieldRef]);
  return <canvas ref={canvas} aria-hidden className={cx("no-print pointer-events-none absolute z-10", className)} />;
}
