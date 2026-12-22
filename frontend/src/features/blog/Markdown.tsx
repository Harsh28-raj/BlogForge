import { memo, useEffect, useState } from "react";
import type { Element, Root } from "hast";
import GithubSlugger from "github-slugger";
import ReactMarkdown from "react-markdown";
import type { Components, Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { resolveAsset } from "@/lib/api/client";

const text = (node: Element | Root): string =>
  node.children.map((child) => (child.type === "text" ? child.value : child.type === "element" ? text(child) : "")).join("");

/** Same slugs as headings() in lib/markdown, so the table of contents can link to them. */
function rehypeHeadingIds() {
  return (tree: Root) => {
    const slugger = new GithubSlugger();
    for (const node of tree.children)
      if (node.type === "element" && /^h[1-6]$/.test(node.tagName)) node.properties.id = slugger.slug(text(node).trim());
  };
}

const isBlank = (node: Element["children"][number]) =>
  (node.type === "text" && !node.value.trim()) || (node.type === "element" && node.tagName === "br");

/** "![alt](src)" alone, or followed by "*caption*", becomes a figure. */
function asFigure(node: Element | undefined) {
  const children = node?.children.filter((child) => !isBlank(child)) ?? [];
  const [image, caption] = children;
  if (image?.type !== "element" || image.tagName !== "img" || children.length > 2) return null;
  if (caption && !(caption.type === "element" && caption.tagName === "em")) return null;
  return { src: String(image.properties.src ?? ""), alt: String(image.properties.alt ?? ""), caption: caption ? text(caption as Element) : "" };
}

function ArticleImage({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken)
    return (
      <span className="slug block px-6 py-10 text-[0.9375rem]">
        This image did not load. {alt && `It shows: ${alt}`}
      </span>
    );
  return <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setBroken(true)} />;
}

const components: Components = {
  a({ href, children }) {
    const external = !!href && /^https?:/i.test(href);
    return (
      <a href={href} {...(external && { target: "_blank", rel: "noopener noreferrer nofollow" })}>
        {children}
      </a>
    );
  },
  p({ node, children }) {
    const figure = asFigure(node);
    if (!figure) return <p>{children}</p>;
    return (
      <figure>
        <ArticleImage src={figure.src} alt={figure.alt} />
        {figure.caption && <figcaption>{figure.caption}</figcaption>}
      </figure>
    );
  },
  img: ({ src, alt }) => <ArticleImage src={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
  // Wide code and tables scroll by themselves, so they must be focusable for keyboard scrolling.
  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
  table: ({ children }) => (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="table-scroll" tabIndex={0} role="group" aria-label="Table">
      <table>{children}</table>
    </div>
  ),
};

type Plugins = NonNullable<Options["rehypePlugins"]>;
const BASE: Plugins = [rehypeHeadingIds];
let highlighted: Plugins | null = null;

const remarkPlugins = [remarkGfm];
/** react-markdown's own filter already drops javascript: and data: urls. */
const urlTransform: Options["urlTransform"] = (url) => {
  if (url.startsWith("/api/")) return resolveAsset(url);
  return /^(https?:|mailto:|#)/i.test(url) ? url : "";
};

/** Raw HTML in the source is shown as text, never rendered. */
export const Markdown = memo(function Markdown({ children }: { children: string }) {
  const [plugins, setPlugins] = useState<Plugins>(highlighted ?? BASE);
  const hasCode = /^[ \t]*(```|~~~)/m.test(children);

  useEffect(() => {
    if (!hasCode || highlighted) return;
    let current = true;
    void import("rehype-highlight")
      .then((module) => {
        highlighted = [...BASE, [module.default, { detect: false }]];
        if (current) setPlugins(highlighted);
      })
      .catch(() => {
        /* Plain code is still readable. */
      });
    return () => {
      current = false;
    };
  }, [hasCode]);

  return (
    <div className="article" dir="auto">
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={plugins} components={components} urlTransform={urlTransform}>
        {children}
      </ReactMarkdown>
    </div>
  );
});
