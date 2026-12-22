import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputClass } from "@/components/ui/Field";
import { api } from "@/lib/api/blogs";
import { ApiError, errorMessage } from "@/lib/api/client";
import { useBlogKey, useInvalidateBlogs } from "@/lib/api/queries";
import type { Blog } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { countWords, replaceSection, sections } from "@/lib/markdown";
import { toast } from "@/lib/toast";
import { Markdown } from "./Markdown";

const PRESETS = [
  { label: "Shorter", text: "Make this about half as long. Keep the most useful points." },
  { label: "Simpler", text: "Use plainer words and shorter sentences, for a reader who is new to this." },
  { label: "Add an example", text: "Add one concrete, realistic example." },
  { label: "More technical", text: "Add technical depth for experienced readers." },
  { label: "Stronger opening", text: "Rewrite the first paragraph so it gets to the point at once." },
];

export function RefineDialog({ blog, onClose }: { blog: Blog; onClose: () => void }) {
  const client = useQueryClient();
  const key = useBlogKey(blog.id);
  const invalidate = useInvalidateBlogs();
  // The list of sources is generated from the research, so there is nothing to rewrite in it.
  const options = useMemo(() => {
    const all = sections(blog.markdown);
    return all.filter((s, i) => !(i === all.length - 1 && s.heading === "Sources"));
  }, [blog.markdown]);
  const [id, setId] = useState(options[0]?.id ?? "");
  const [instruction, setInstruction] = useState("");
  const [empty, setEmpty] = useState(false);
  const [side, setSide] = useState<"before" | "after">("after");
  const request = useRef<AbortController | null>(null);
  const before = options.find((s) => s.id === id);

  const refine = useMutation({
    mutationFn: () => {
      request.current = new AbortController();
      return api.refine(blog.id, before!.heading, instruction.trim(), request.current.signal);
    },
  });
  const accept = useMutation({
    mutationFn: (replacement: string) => api.update(blog.id, { markdown: replaceSection(blog.markdown, id, replacement) }),
    onSuccess: (updated) => {
      client.setQueryData(key, updated);
      invalidate();
      toast("Section replaced", "success");
      onClose();
    },
  });
  // Closing the dialog abandons a rewrite nobody will read.
  useEffect(() => () => request.current?.abort(), []);

  const after = refine.data?.markdown;
  const { instruction: instructionError, heading: headingError } = (refine.error instanceof ApiError && refine.error.fields) || {};

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!instruction.trim()) {
      setEmpty(true);
      return;
    }
    refine.mutate();
  }

  if (options.length === 0)
    return (
      <Dialog open onClose={onClose} title="Refine a section" className="max-w-lg">
        <p className="p-5 text-lead">This article has no second-level headings, so there is no section to pick. Add a line that starts with ## in the editor.</p>
      </Dialog>
    );

  return (
    <Dialog open onClose={onClose} title={after ? "Compare the two versions" : "Refine a section"} className={after ? "max-w-6xl" : "max-w-xl"}>
      {after && before ? (
        <>
          <div role="group" aria-label="Version" className="flex gap-2 px-5 pt-4 lg:hidden">
            {(["before", "after"] as const).map((name) => (
              <Button key={name} variant={side === name ? "solid" : "outline"} aria-pressed={side === name} onClick={() => setSide(name)}>
                {name === "before" ? "Current" : "Rewritten"}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-1 min-h-0 flex-1 gap-px overflow-hidden lg:grid-cols-2 lg:bg-line">
            <Version name="Current" markdown={before.markdown} hidden={side !== "before"} />
            <Version name="Rewritten" markdown={after} hidden={side !== "after"} />
          </div>
          <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-line p-4">
            {accept.isError && (
              <p role="alert" className="mr-auto font-medium text-danger">
                Not saved. {errorMessage(accept.error)}
              </p>
            )}
            <Button variant="ghost" onClick={() => refine.reset()}>
              Try another instruction
            </Button>
            <Button onClick={onClose}>Keep current</Button>
            <Button variant="solid" busy={accept.isPending} onClick={() => accept.mutate(after)}>
              Use rewritten
            </Button>
          </footer>
        </>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-6 overflow-y-auto p-5">
          <Field label="Section" error={headingError}>
            {(props) => (
              <select {...props} className={inputClass} value={id} disabled={refine.isPending} onChange={(event) => setId(event.target.value)}>
                {options.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.heading}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div>
            <Field label="What should change?" error={empty ? "Say what should change, or pick one of the suggestions." : instructionError}>
              {(props) => (
                <textarea
                  {...props}
                  rows={3}
                  className={inputClass}
                  value={instruction}
                  disabled={refine.isPending}
                  onChange={(event) => {
                    setInstruction(event.target.value);
                    setEmpty(false);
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
                    setEmpty(false);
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
