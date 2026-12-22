import { useRouteError } from "react-router";
import { Button, ButtonLink } from "@/components/ui/Button";
import { usePageTitle } from "@/lib/page";

/** After a new deploy, a tab that was already open asks for route files that no longer exist. */
const isStaleChunk = (error: unknown) =>
  error instanceof TypeError && /dynamically imported module|module script|Importing a module/i.test(error.message);

export function RouteError({ inShell = false }: { inShell?: boolean }) {
  const error = useRouteError();
  const stale = isStaleChunk(error);
  usePageTitle("Page error");
  const Tag = inShell ? "div" : "main";
  return (
    <Tag role="alert" className="mx-auto max-w-2xl px-4 py-24">
      <h1 className="font-display text-4xl font-semibold">{stale ? "BlogForge was updated" : "This page stopped working"}</h1>
      <p className="mt-3 text-lead">
        {stale
          ? "Reload to get the new version. Your blogs are saved on the server."
          : "Reload the page to try again. Your saved blogs are not affected. If it keeps happening, open the library and choose the blog again."}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button variant="solid" onClick={() => location.reload()}>
          Reload page
        </Button>
        <ButtonLink to="/app">Open library</ButtonLink>
      </div>
    </Tag>
  );
}
