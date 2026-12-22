import { useState } from "react";
import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { LazyMotion, MotionConfig, MotionGlobalConfig } from "motion/react";
import { Toaster } from "./components/ui/Toaster";
import { createQueryClient } from "./lib/api/queries";
import { SPRING, applyMotionTokens } from "./lib/motion";
import { reducedStore, useReducedMotion } from "./lib/preferences";

applyMotionTokens();
// "Reduced" in the library only drops movement. Here it means that every state changes at once.
const followPreference = () => void (MotionGlobalConfig.skipAnimations = reducedStore.get());
followPreference();
reducedStore.subscribe(followPreference);
const loadFeatures = () => import("./lib/motion-features").then((module) => module.default);

export function Providers({ children, client: given }: { children: ReactNode; client?: QueryClient }) {
  const [client] = useState(() => given ?? createQueryClient());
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
