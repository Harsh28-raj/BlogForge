import { useState } from "react";
import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, MotionConfig } from "motion/react";
import { Toaster } from "./components/ui/Toaster";
import { createQueryClient } from "./lib/api/queries";
import { SPRING, applyMotionTokens } from "./lib/motion";
import { useReducedMotion } from "./lib/preferences";

applyMotionTokens();
const loadFeatures = () => import("./lib/motion-features").then((module) => module.default);

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  const reduced = useReducedMotion();
  return (
    <QueryClientProvider client={client}>
      <LazyMotion features={loadFeatures} strict>
        <MotionConfig reducedMotion={reduced ? "always" : "never"} transition={SPRING.shift}>
          {children}
          <Toaster />
        </MotionConfig>
      </LazyMotion>
    </QueryClientProvider>
  );
}
