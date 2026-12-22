import { useState } from "react";
import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { Toaster } from "./components/ui/Toaster";
import { createQueryClient } from "./lib/api/queries";
import { useReducedMotion } from "./lib/preferences";

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  const reduced = useReducedMotion();
  return (
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion={reduced ? "always" : "never"}>
          {children}
          <Toaster />
        </MotionConfig>
      </LazyMotion>
    </QueryClientProvider>
  );
}
