import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bold, Code, Heading2, Italic, Link2, List, ListOrdered, Quote } from "lucide-react";
import { useBlocker } from "react-router";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { FieldError, inputClass } from "@/components/ui/Field";
import { api } from "@/lib/api/blogs";
import { errorMessage } from "@/lib/api/client";
import { useBlogKey, useInvalidateBlogs } from "@/lib/api/queries";
import type { Blog } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { plural } from "@/lib/format";
import { countWords, joinTitle, splitTitle } from "@/lib/markdown";
import { Markdown } from "./Markdown";

type Wrap = { before: string; after: string; placeholder: string } | { line: string; placeholder: string };
const TOOLS: { label: string; icon: typeof Bold; key?: string; edit: Wrap }[] = [
  { label: "Bold", icon: Bold, key: "b", edit: { before: "**", after: "**", placeholder: "bold text" } },
  { label: "Italic", icon: Italic, key: "i", edit: { before: "*", after: "*", placeholder: "italic text" } },
  { label: "Heading", icon: Heading2, edit: { line: "## ", placeholder: "Heading" } },
  { label: "Link", icon: Link2, edit: { before: "[", after: "](https://)", placeholder: "link text" } },
  { label: "List", icon: List, edit: { line: "- ", placeholder: "Item" } },
  { label: "Numbered list", icon: ListOrdered, edit: { line: "1. ", placeholder: "Item" } },
  { label: "Quote", icon: Quote, edit: { line: "> ", placeholder: "Quote" } },
  { label: "Code", icon: Code, edit: { before: "`", after: "`", placeholder: "code" } },
];

/** execCommand is the only way to change a textarea and keep the browser's own undo history. */
function insert(field: HTMLTextAreaElement, text: string, selectFrom: number, selectTo: number) {
  const start = field.selectionStart;
  if (!document.execCommand?.("insertText", false, text)) {
    field.setRangeText(text, start, field.selectionEnd, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  field.setSelectionRange(start + selectFrom, start + selectTo);
}

function applyTool(field: HTMLTextAreaElement, edit: Wrap) {
  field.focus();
  const { selectionStart: start, selectionEnd: end, value } = field;
  if ("line" in edit) {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    field.setSelectionRange(lineStart, end);
    const lines = (value.slice(lineStart, end) || edit.placeholder).split("\n");
    const text = lines.map((line) => edit.line + line).join("\n");
    insert(field, text, edit.line.length, text.length);
    return;
  }
  const chosen = value.slice(start, end) || edit.placeholder;
  insert(field, edit.before + chosen + edit.after, edit.before.length, edit.before.length + chosen.length);
}

export function Editor({ blog, onClose }: { blog: Blog; onClose: () => void }) {
  const client = useQueryClient();
  const key = useBlogKey(blog.id);
  const invalidate = useInvalidateBlogs();
  const field = useRef<HTMLTextAreaElement>(null);
  const [saved, setSaved] = useState(() => ({ title: blog.title, body: splitTitle(blog.markdown).body }));
  const [title, setTitle] = useState(saved.title);
  const [body, setBody] = useState(saved.body);
  const [view, setView] = useState<"write" | "preview">("write");
  const preview = useDeferredValue(body);
  const dirty = title !== saved.title || body !== saved.body;
  const titleError = title.trim() ? undefined : "Give the blog a title before you save.";

  const save = useMutation({
    mutationFn: (draft: { title: string; body: string }) =>
      api.update(blog.id, { title: draft.title.trim(), markdown: joinTitle(draft.title, draft.body) }),
    onSuccess: (updated, draft) => {
      client.setQueryData(key, updated);
      // Typing may have continued while saving; only what was sent counts as saved.
      setSaved(draft);
      invalidate();
    },
  });

  const trySave = useCallback(() => {
    if (dirty && title.trim() && !save.isPending) save.mutate({ title, body });
  }, [dirty, title, body, save]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        trySave();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [trySave]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);
  const blocker = useBlocker(dirty);

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const tool = (event.ctrlKey || event.metaKey) && !event.shiftKey && TOOLS.find((t) => t.key === event.key.toLowerCase());
    if (!tool) return;
    event.preventDefault();
    applyTool(event.currentTarget, tool.edit);
  }

  const status = save.isPending ? "Saving" : dirty ? "Unsaved changes" : save.isSuccess ? "All changes saved" : "No changes yet";

  return (
    <div>
      <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-bg px-4 py-2.5 md:-mx-8 md:px-8">
        <h1 className="font-semibold">Editing</h1>
        <p role="status" className="text-[0.9375rem] text-lead">
          {status}
        </p>
        <div className="ml-auto flex gap-2">
          <Button onClick={onClose}>{dirty ? "Close" : "Done"}</Button>
          <Button variant="solid" aria-keyshortcuts="Control+S Meta+S" busy={save.isPending} disabled={!dirty || !!titleError} onClick={trySave}>
            Save changes
          </Button>
        </div>
        {save.isError && (
          <p role="alert" className="basis-full font-medium text-danger">
            Not saved. {errorMessage(save.error)}
          </p>
        )}
      </div>

      <div className="mt-6">
        <label htmlFor="blog-title" className="mb-1.5 block font-semibold">
          Title
        </label>
        <input
          id="blog-title"
          className={cx(inputClass, "font-display !text-2xl font-semibold")}
          value={title}
          aria-invalid={titleError ? true : undefined}
          aria-describedby={titleError ? "blog-title-error" : undefined}
          onChange={(event) => setTitle(event.target.value)}
        />
        {titleError && <FieldError id="blog-title-error">{titleError}</FieldError>}
      </div>

      <div role="group" aria-label="Editor view" className="mt-5 flex gap-2 lg:hidden">
        {(["write", "preview"] as const).map((name) => (
          <Button key={name} variant={view === name ? "solid" : "outline"} aria-pressed={view === name} onClick={() => setView(name)}>
            {name === "write" ? "Write" : "Preview"}
          </Button>
        ))}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className={cx("min-w-0", view === "preview" && "max-lg:hidden")}>
          <div role="toolbar" aria-label="Formatting" className="flex flex-wrap rounded-t-control border border-b-0 border-control bg-sheet p-1">
            {TOOLS.map(({ label, icon: Icon, key: shortcut, edit }) => (
              <Button
                key={label}
                variant="ghost"
                icon
                aria-label={label}
                title={shortcut ? `${label} (Ctrl+${shortcut.toUpperCase()})` : label}
                // Keeps the text selection while the button is pressed.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => field.current && applyTool(field.current, edit)}
              >
                <Icon aria-hidden className="size-4.5" />
              </Button>
            ))}
          </div>
          <textarea
            ref={field}
            aria-label="Article in Markdown"
            spellCheck
            className="block h-[70dvh] w-full resize-none rounded-b-control border border-control bg-sheet p-4 font-mono text-[0.9375rem] leading-relaxed focus-visible:-outline-offset-2"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <p className="mt-2 text-sm text-lead">{plural(countWords(preview), "word")}</p>
        </div>
        <section
          aria-label="Preview"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className={cx("min-w-0 overflow-y-auto border border-line bg-sheet p-5 md:p-8 lg:h-[calc(70dvh+3.375rem)]", view === "write" && "max-lg:hidden")}
        >
          <p className="mb-6 font-display text-3xl leading-tight font-semibold">{title}</p>
          <Markdown>{preview}</Markdown>
        </section>
      </div>

      <ConfirmDialog
        open={blocker.state === "blocked"}
        title="Leave without saving?"
        body="Your last changes to this blog are not saved. If you leave now they are lost."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={() => blocker.proceed?.()}
        onClose={() => blocker.reset?.()}
      />
    </div>
  );
}
