import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/Field";
import { api } from "@/lib/api/blogs";
import { ApiError, errorMessage, isStaleText } from "@/lib/api/client";
import { useBlogKey, useFreshBlog, useInvalidateBlogs } from "@/lib/api/queries";
import type { Blog } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { countWords, locateSection, replaceSection, sections } from "@/lib/markdown";
import type { MarkdownSection } from "@/lib/markdown";
import { toast } from "@/lib/toast";
import { copyText } from "./copy";
import { Markdown } from "./Markdown";

const PRESETS = [
  { label: "Shorter", text: "Make this about half as long. Keep the most useful points." },
  { label: "Simpler", text: "Use plainer words and shorter sentences, for a reader who is new to this." },
  { label: "Add an example", text: "Add one concrete, realistic example." },
  { label: "More technical", text: "Add technical depth for experienced readers." },
  { label: "Stronger opening", text: "Rewrite the first paragraph so it gets to the point at once." },
];

const MIN_INSTRUCTION = 3;

export function RefineDialog({ blog, onClose }: { blog: Blog; onClose: () => void }) {
  const client = useQueryClient();
  const key = useBlogKey(blog.id);
  const invalidate = useInvalidateBlogs();
  const fresh = useFreshBlog(blog.id);
  // The list of sources is generated from the research, so there is nothing to rewrite in it.
  const options = useMemo(() => {
    const all = sections(blog.markdown);
    return all.filter((s, i) => !(i === all.length - 1 && s.heading === "Sources"));
  }, [blog.markdown]);
  const [index, setIndex] = useState(options[0]?.index ?? 0);
  const [instruction, setInstruction] = useState("");
  const [tooShort, setTooShort] = useState(false);
  const [side, setSide] = useState<"before" | "after">("after");
  // The article the rewrite was made from. It stays put if the blog changes behind this dialog.
  const [base, setBase] = useState<{ blog: Blog; section: MarkdownSection | undefined } | null>(null);
  const request = useRef<AbortController | null>(null);

  const refine = useMutation({
    mutationFn: (target: { section: MarkdownSection }) => {
      request.current = new AbortController();
      return api.refine(blog.id, target.section, instruction.trim(), request.current.signal);
    },
    // The article changed since it was loaded. Show its current sections before anyone tries again.
    onError: (error, { section }) => {
      if (!(error instanceof ApiError && error.code === "conflict")) return;
      fresh().then(
        (newest) => setIndex(locateSection(newest.markdown, section)?.index ?? 0),
        () => {},
      );
    },
  });
  const accept = useMutation({
    mutationFn: ({ markdown, version }: { markdown: string; version: number }) => api.update(blog.id, { markdown, text_version: version }),
    onSuccess: (updated) => {
      client.setQueryData(key, updated);
      invalidate();
      toast("Section replaced", "success");
      onClose();
    },
  });
  /** Both answers to "the blog changed elsewhere" start from what the server has now. */
  const settle = useMutation({
    mutationFn: async (choice: "theirs" | "mine") => ({ choice, newest: await fresh() }),
    onSuccess: ({ choice, newest }) => {
      if (choice === "mine") return accept.mutate({ markdown: merged!, version: newest.text_version });
      setBase({ blog: newest, section: base?.section && locateSection(newest.markdown, base.section) });
      accept.reset();
    },
  });
  // Closing the dialog abandons a rewrite nobody will read.
  useEffect(() => () => request.current?.abort(), []);

  const after = refine.data?.markdown;
  const before = base?.section;
  const merged = base && before && after ? replaceSection(base.blog.markdown, before, after) : null;
  const stale = isStaleText(accept.error);
  const { instruction: instructionError, heading: headingError } = (refine.error instanceof ApiError && refine.error.fields) || {};

  function submit(event: FormEvent) {
    event.preventDefault();
    const section = options.find((s) => s.index === index);
    if (instruction.trim().length < MIN_INSTRUCTION || !section) {
      setTooShort(true);
      return;
    }
    setBase({ blog, section });
    accept.reset();
    refine.mutate({ section });
  }

  if (options.length === 0)
    return (
      <Dialog open onClose={onClose} title="Refine a section" className="max-w-lg">
        <p className="p-5 text-lead">This article has no second-level headings, so there is no section to pick. Add a line that starts with ## in the editor.</p>
      </Dialog>
    );

  return (
    <Dialog open onClose={onClose} title={after ? "Compare the two versions" : "Refine a section"} className={after ? "max-w-6xl" : "max-w-xl"}>
      {after && base ? (
        <>
          <div role="group" aria-label="Version" className="flex gap-2 px-5 pt-4 lg:hidden">
            {(["before", "after"] as const).map((name) => (
              <Button key={name} variant={side === name ? "solid" : "outline"} aria-pressed={side === name} onClick={() => setSide(name)}>
                {name === "before" ? "Current" : "Rewritten"}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-1 min-h-0 flex-1 gap-px overflow-hidden lg:grid-cols-2 lg:bg-line">
            <Version
              name="Current"
              markdown={before?.markdown ?? "This section is not in the newer version of the blog. Copy the rewritten text if you still want to use it."}
              hidden={side !== "before"}
            />
            <Version name="Rewritten" markdown={after} hidden={side !== "after"} />
          </div>
          <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-line p-4">
            {stale ? (
              <div role="alert" className="basis-full">
                <p className="font-semibold">Not saved. This blog was changed somewhere else in the meantime.</p>
                <p className="text-lead">Load the newer version and put this section into it, or replace the newer version with yours.</p>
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
              (accept.isError || settle.isError) && (
                <p role="alert" className="mr-auto font-medium text-danger">
                  Not saved. {errorMessage(accept.error ?? settle.error)}
                </p>
              )
            )}
            {(stale || !before) && <Button onClick={() => void copyText(after, "Rewritten section copied")}>Copy rewritten</Button>}
            <Button variant="ghost" onClick={() => refine.reset()}>
              Try another instruction
            </Button>
            <Button onClick={onClose}>Keep current</Button>
            <Button
              variant="solid"
              busy={accept.isPending}
              disabled={!merged || stale || settle.isPending}
              onClick={() => merged && accept.mutate({ markdown: merged, version: base.blog.text_version })}
            >
              Use rewritten
            </Button>
          </footer>
        </>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-6 overflow-y-auto p-5">
          <Field label="Section" error={headingError}>
            {(props) => (
              <select {...props} className={inputClass} value={index} disabled={refine.isPending} onChange={(event) => setIndex(Number(event.target.value))}>
                {options.map((section) => (
                  <option key={section.index} value={section.index}>
                    {section.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div>
            <Field label="What should change?" error={tooShort ? `Say what should change in at least ${MIN_INSTRUCTION} characters, or pick a suggestion.` : instructionError}>
              {(props) => (
                <textarea
                  {...props}
                  rows={3}
                  className={inputClass}
                  value={instruction}
                  disabled={refine.isPending}
                  onChange={(event) => {
                    setInstruction(event.target.value);
                    setTooShort(false);
                  }}
                />
              )}
            </Field>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Suggestions">
              {PRESETS.map((preset) => (
                <Button
                  key={preset.label}
                  disabled={refine.isPending}
                  className="!px-3 font-medium"
                  onClick={() => {
                    setInstruction(preset.text);
                    setTooShort(false);
                  }}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>
          {refine.isError && !instructionError && !headingError && (
            <p role="alert" className="font-medium text-danger">
              {errorMessage(refine.error)}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <p role="status" className="mr-auto text-[0.9375rem] text-lead">
              {refine.isPending ? "Rewriting. This usually takes a few seconds." : "Nothing changes until you accept it."}
            </p>
            <Button type="submit" variant="primary" busy={refine.isPending}>
              Rewrite section
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function Version({ name, markdown, hidden }: { name: string; markdown: string; hidden: boolean }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <section tabIndex={0} aria-label={`${name} version`} className={cx("overflow-y-auto bg-sheet p-5 focus-visible:-outline-offset-2 md:p-8", hidden && "max-lg:hidden")}>
      <p className="mb-5 flex justify-between gap-3 border-b border-line pb-2 text-[0.9375rem]">
        <span className="font-semibold">{name}</span>
        <span className="text-lead">{countWords(markdown)} words</span>
      </p>
      <Markdown>{markdown}</Markdown>
    </section>
  );
}
