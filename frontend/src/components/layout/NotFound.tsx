import * as m from "motion/react-m";
import { ButtonLink } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import { SPRING } from "@/lib/motion";
import { usePageTitle } from "@/lib/page";

export function NotFound({ standalone = false }: { standalone?: boolean }) {
  usePageTitle("Page not found");
  const Tag = standalone ? "main" : "div";
  return (
    <Tag className={cx("mx-auto max-w-3xl px-4", standalone ? "py-24" : "py-16")}>
      {/* A sort dropped into an empty case lands crooked and stays that way. */}
      <m.h1
        className="slug w-fit py-2 pr-5 pl-6 font-display text-4xl font-semibold sm:text-5xl"
        initial={{ opacity: 0, y: -140, rotate: 5 }}
        animate={{ opacity: 1, y: 0, rotate: -2 }}
        transition={{ ...SPRING.drop, opacity: { duration: 0.12 } }}
      >
        Nothing is set here
      </m.h1>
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
