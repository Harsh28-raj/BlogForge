import { ButtonLink } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { usePageTitle } from "@/lib/page";

export function NotFound({ standalone = false }: { standalone?: boolean }) {
  usePageTitle("Page not found");
  const Tag = standalone ? "main" : "div";
  return (
    <Tag className={cx("mx-auto max-w-3xl px-4", standalone ? "py-24" : "py-16")}>
      <h1 className="font-display text-5xl font-semibold">
        <span className="slug inline-block py-2 pr-5 pl-6">Nothing is set here</span>
      </h1>
      <p className="mt-6 max-w-[52ch] text-lead">The address does not match a page. It may have been mistyped, or the blog it pointed to was deleted.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <ButtonLink to="/app" variant="solid">
          Open library
        </ButtonLink>
        <ButtonLink to="/">Go to the start page</ButtonLink>
      </div>
    </Tag>
  );
}
