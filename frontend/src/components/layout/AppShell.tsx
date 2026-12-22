import { Suspense, lazy, useEffect, useState } from "react";
import { ChartNoAxesColumn, LibraryBig, PenLine, Search, Settings as SettingsIcon } from "lucide-react";
import { NavLink, Outlet, useNavigation } from "react-router";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Marker } from "@/components/ui/Marker";
import { DemoTag } from "@/components/ui/Status";
import { useConfig } from "@/lib/api/queries";
import { cx } from "@/lib/cx";
import { ServerNotice } from "./ServerNotice";
import { ThemeToggle } from "./ThemeToggle";
import { Wordmark } from "./Wordmark";

const CommandPalette = lazy(() => import("./CommandPalette"));

const NAV = [
  { to: "/app", label: "Library", icon: LibraryBig, end: true },
  { to: "/app/new", label: "New blog", icon: PenLine, end: true, mobileOnly: true },
  { to: "/app/insights", label: "Insights", icon: ChartNoAxesColumn },
  { to: "/app/settings", label: "Settings", icon: SettingsIcon },
];
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function AppShell() {
  const { data: config } = useConfig();
  const [palette, setPalette] = useState(false);
  const loading = useNavigation().state === "loading";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPalette((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-ink px-4 py-3 font-semibold text-sheet focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className="no-print border-b border-line bg-bg">
        <div className="flex h-16 items-center gap-2 px-4 md:px-8">
          <Wordmark />
          {config?.demo_mode && (
            <span className="ml-2 max-sm:hidden">
              <DemoTag label="Demo mode" />
            </span>
          )}
          <nav aria-label="Main" className="ml-2 hidden h-full gap-1 md:flex lg:ml-6">
            {NAV.filter((item) => !item.mobileOnly).map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cx(
                    "relative isolate flex items-center px-2 font-medium lg:px-3 transition-colors duration-150",
                    isActive ? "text-ink" : "text-lead hover:text-ink",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && <Marker id="nav" className="inset-x-0 bottom-0 h-1 rounded-metal bg-ink" />}
                    {label}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" className="max-lg:w-11 max-lg:px-0" aria-keyshortcuts="Control+K Meta+K" onClick={() => setPalette(true)}>
              <Search aria-hidden className="size-5" />
              <span className="sr-only">Search and commands</span>
              <kbd aria-hidden className="font-sans text-sm font-medium text-lead max-lg:hidden">{isMac ? "⌘ K" : "Ctrl K"}</kbd>
            </Button>
            <ThemeToggle />
            <ButtonLink to="/app/new" className="ml-1 max-lg:px-3 max-md:hidden lg:ml-2">
              <PenLine aria-hidden className="size-4" />
              New blog
            </ButtonLink>
          </div>
        </div>
      </header>
      <ServerNotice />
      <main id="main" tabIndex={-1} aria-busy={loading || undefined} className="flex-1 overflow-x-clip pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-16">
        <Outlet />
      </main>
      <nav
        aria-label="Main"
        className="no-print fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-sheet pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cx("relative isolate flex h-16 flex-col items-center justify-center gap-1 text-[0.8125rem] font-medium transition-colors duration-150", isActive ? "text-ink" : "text-lead")
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <Marker id="nav-small" className="inset-x-3 top-0 h-1 rounded-metal bg-ink" />}
                <Icon aria-hidden className="size-5" />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <Suspense>{palette && <CommandPalette onClose={() => setPalette(false)} />}</Suspense>
    </div>
  );
}
