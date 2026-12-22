import { useEffect, useRef } from "react";
import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { focusStart } from "@/lib/focus";

/** Moves focus to the new page's heading after navigation, so keyboard and screen reader users start there. */
export function RootLayout() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!document.querySelector("main h1")?.contains(document.activeElement)) focusStart();
  }, [pathname]);
  return (
    <>
      <Outlet />
      <ScrollRestoration />
    </>
  );
}
