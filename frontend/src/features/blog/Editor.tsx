import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bold, Code, Heading2, Italic, Link2, List, ListOrdered, Quote } from "lucide-react";
import { useBlocker } from "react-router";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { FieldError, inputClass } from "@/components/ui/Field";
import { api } from "@/lib/api/blogs";
import { ApiError, errorMessage, isStaleText } from "@/lib/api/client";
import { useBlogKey, useFreshBlog, useInvalidateBlogs } from "@/lib/api/queries";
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

interface Draft {
  title: string;
  body: string;
}
const draftOf = (blog: Blog): Draft => ({ title: blog.title, body: splitTitle(blog.markdown).body });

export function Editor({ blog, onClose }: { blog: Blog; onClose: () => void }) {
  const client = useQueryClient();
  const key = useBlogKey(blog.id);
  const invalidate = useInvalidateBlogs();
  const field = useRef<HTMLTextAreaElement>(null);
  const [saved, setSaved] = useState(() => draftOf(blog));
  const [title, setTitle] = useState(saved.title);
  const [body, setBody] = useState(saved.body);
  const [view, setView] = useState<"write" | "preview">("write");
  const preview = useDeferredValue(body);
  const dirty = title !== saved.title || body !== saved.body;
  const [version, setVersion] = useState(blog.text_version);
  /** The version that was not kept after a conflict. It stays one click away until the editor closes. */
  const [aside, setAside] = useState<Draft | null>(null);
  const fresh = useFreshBlog(blog.id);

  const save = useMutation({
    mutationFn: ({ draft, over }: { draft: Draft; over: number }) =>
      api.update(blog.id, { title: draft.title.trim(), markdown: joinTitle(draft.title, draft.body), text_version: over }),
    onSuccess: (updated, { draft }) => {
      client.setQueryData(key, updated);
      setVersion(updated.text_version);
      // Typing may have continued while saving; only what was sent counts as saved.
      setSaved(draft);
      invalidate();
    },
  });

  const settle = useMutation({
    mutationFn: async (keep: "theirs" | "mine") => ({ keep, newest: await fresh() }),
    onSuccess: ({ keep, newest }) => {
      const theirs = draftOf(newest);
      if (keep === "mine") {
        setAside(theirs);
        save.mutate({ draft: { title, body }, over: newest.text_version });
        return;
      }
      setAside({ title, body });
      setTitle(theirs.title);
      setBody(theirs.body);
      setSaved(theirs);
      setVersion(newest.text_version);
      save.reset();
    },
  });
  const stale = isStaleText(save.error);
  const refused = (save.error instanceof ApiError && !stale && save.error.fields) || {};
  // Nothing typed yet, so a newer version that arrives from the server simply takes this one's place.
  if (!dirty && !aside && !save.isPending && blog.text_version > version) {
    const newer = draftOf(blog);
    setVersion(blog.text_version);
    setSaved(newer);
    setTitle(newer.title);
    setBody(newer.body);
  }
  const titleError = title.trim() ? refused.title : "Give the blog a title before you save.";
  const change = (apply: () => void) => {
    apply();
    // The question about the newer version stays until it is answered.
    if (save.isError && !stale) save.reset();
  };

  const trySave = useCallback(() => {
    if (dirty && title.trim() && !save.isPending && !stale) save.mutate({ draft: { title, body }, over: version });
  }, [dirty, title, body, save, stale, version]);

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
          <Button variant="solid" aria-keyshortcuts="Control+S Meta+S" busy={save.isPending} disabled={!dirty || !title.trim() || stale} onClick={trySave}>
            Save changes
          </Button>
        </div>
        {stale ? (
          <div role="alert" className="basis-full border-l-4 border-danger bg-sheet p-4">
            <p className="font-semibold">Not saved. This blog was changed somewhere else after you opened it.</p>
            <p className="text-lead">Choose the version to go on with. The other one stays here until you close the editor.</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <Button busy={settle.isPending} onClick={() => settle.mutate("theirs")}>
                Load newer version
              </Button>
              <Button variant="danger" disabled={settle.isPending} onClick={() => settle.mutate("mine")}>
                Save mine over it
              </Button>
            </div>
          </div>
        ) : (
          save.isError &&
          !refused.title &&
          !refused.markdown && (
            <p role="alert" className="basis-full font-medium text-danger">
              Not saved. {errorMessage(save.error)}
            </p>
          )
        )}
        {settle.isError && (
          <p role="alert" className="basis-full font-medium text-danger">
            {errorMessage(settle.error)}
          </p>
        )}
        {aside && !stale && (
          <div className="flex basis-full flex-wrap items-center gap-3">
            <p>The other version is kept until you close the editor.</p>
            <Button
              onClick={() => {
                setAside({ title, body });
                setTitle(aside.title);
                setBody(aside.body);
              }}
            >
              Switch to the other version
            </Button>
          </div>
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
          onChange={(event) => change(() => setTitle(event.target.value))}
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
            aria-invalid={refused.markdown ? true : undefined}
            aria-describedby={refused.markdown ? "blog-body-error" : undefined}
            onChange={(event) => change(() => setBody(event.target.value))}
            onKeyDown={onKeyDown}
          />
          {refused.markdown && <FieldError id="blog-body-error">{refused.markdown}</FieldError>}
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
