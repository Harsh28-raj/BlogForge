import type { RouteObject } from "react-router";
import { AppShell } from "./components/layout/AppShell";
import { NotFound } from "./components/layout/NotFound";
import { RootLayout } from "./components/layout/RootLayout";
import { RouteError } from "./components/layout/RouteError";
import { RouteFallback } from "./components/layout/RouteFallback";

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    errorElement: <RouteError />,
    HydrateFallback: RouteFallback,
    children: [
      { path: "/", lazy: async () => ({ Component: (await import("./features/landing/Landing")).Landing }) },
      {
        path: "/app",
        element: <AppShell />,
        children: [
          {
            errorElement: <RouteError inShell />,
            children: [
              { index: true, lazy: async () => ({ Component: (await import("./features/library/Library")).Library }) },
              { path: "new", lazy: async () => ({ Component: (await import("./features/composer/Composer")).Composer }) },
              { path: "blogs/:id", lazy: async () => ({ Component: (await import("./features/blog/BlogPage")).BlogPage }) },
              { path: "insights", lazy: async () => ({ Component: (await import("./features/insights/Insights")).Insights }) },
              { path: "settings", lazy: async () => ({ Component: (await import("./features/settings/Settings")).Settings }) },
              { path: "*", element: <NotFound /> },
            ],
          },
        ],
      },
      { path: "*", element: <NotFound standalone /> },
    ],
  },
];
