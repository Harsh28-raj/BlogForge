import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Choice, Field, inputClass } from "@/components/ui/Field";
import { API_ORIGIN, errorMessage } from "@/lib/api/client";
import { useConfig } from "@/lib/api/queries";
import { cx } from "@/lib/cx";
import { usePageTitle } from "@/lib/page";
import { setMotion, useMotionPreference, useTheme } from "@/lib/preferences";
import type { MotionPreference, ThemePreference } from "@/lib/preferences";
import { useStore } from "@/lib/store";
import { changeTheme } from "@/lib/view-transition";
import { toast } from "@/lib/toast";
import { isWorkspaceId, resetWorkspace, setWorkspaceId, workspaceStore } from "@/lib/workspace";
import { copyText } from "../blog/copy";

export function Settings() {
  usePageTitle("Settings");
  const theme = useTheme();
  const motion = useMotionPreference();
  return (
    <div className="max-w-5xl px-4 pt-8 md:px-8 md:pt-12">
      <h1 className="font-display text-4xl font-semibold md:text-5xl">Settings</h1>
      <div className="mt-8">
        <Group title="Appearance" text="Saved in this browser.">
          <Choice
            legend="Theme"
            name="theme"
            value={theme}
            onChange={(value: ThemePreference) => changeTheme(value, document.querySelector(`input[name=theme][value=${value}]`)?.parentElement)}
            options={[
              { value: "system", label: "Same as device" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
          <Choice
            className="mt-7"
            legend="Motion"
            name="motion"
            value={motion}
            onChange={(value: MotionPreference) => setMotion(value)}
            options={[
              { value: "system", label: "Same as device" },
              { value: "full", label: "Full" },
              { value: "reduced", label: "Reduced" },
            ]}
            hint="Reduced motion removes the glow and movement. Colours and labels still show what is happening."
          />
        </Group>
        <Workspace />
        <Server />
      </div>
    </div>
  );
}

function Group({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-x-12 gap-y-5 border-t border-line py-9 md:grid-cols-[16rem_minmax(0,1fr)]">
      <div>
        <h2 className="font-display text-2xl font-semibold">{title}</h2>
        <div className="mt-2 text-[0.9375rem] text-lead">{text}</div>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Workspace() {
  const id = useStore(workspaceStore);
  const client = useQueryClient();
  const [visible, setVisible] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);

  function restore(event: FormEvent) {
    event.preventDefault();
    if (!isWorkspaceId(draft)) {
      setError("That is not a workspace id. It looks like 8 characters, then 4, 4, 4 and 12, joined by hyphens.");
      return;
    }
    setWorkspaceId(draft);
    client.removeQueries({ predicate: (query) => query.queryKey[1] === "blogs" || query.queryKey[1] === "stats" });
    setDraft("");
    toast("Workspace opened", "success");
  }

  return (
    <Group title="Workspace" text="Your blogs belong to this id, not to an account. Anyone who has it can read, change and delete them, so treat it like a password.">
      <Field label="Workspace id" hint="Copy it somewhere safe if you want to reach these blogs after clearing this browser.">
        {(props) => (
          <div className="flex gap-2">
            <input {...props} readOnly type={visible ? "text" : "password"} autoComplete="off" value={id} className={cx(inputClass, "min-w-0 font-mono !text-sm")} onFocus={(event) => event.target.select()} />
            <Button icon aria-label={visible ? "Hide workspace id" : "Show workspace id"} aria-pressed={visible} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
            </Button>
            <Button icon aria-label="Copy workspace id" onClick={() => void copyText(id, "Workspace id copied")}>
              <Copy aria-hidden className="size-4" />
            </Button>
          </div>
        )}
      </Field>
      <form onSubmit={restore} noValidate className="mt-7">
        <Field label="Open another workspace" error={error} hint="Paste the id from your other device. Copy the current id first if you want to come back to it.">
          {(props) => (
            <div className="flex gap-2">
              <input
                {...props}
                autoComplete="off"
                spellCheck={false}
                className={cx(inputClass, "min-w-0 font-mono !text-sm")}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError(undefined);
                }}
              />
              <Button type="submit">Open</Button>
            </div>
          )}
        </Field>
      </form>
      <Button variant="danger" className="mt-7" onClick={() => setConfirming(true)}>
        Start an empty workspace
      </Button>
      <ConfirmDialog
        open={confirming}
        title="Start an empty workspace?"
        body="This browser will forget the current workspace id. Without a copy of that id you cannot reach the blogs in it again."
        confirmLabel="Start empty"
        cancelLabel="Keep this workspace"
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          resetWorkspace();
          setConfirming(false);
          toast("New workspace started", "success");
        }}
      />
    </Group>
  );
}

function Server() {
  const { data, isError, isFetching, error, refetch } = useConfig();
  const provider = { huggingface: "Hugging Face", gemini: "Gemini", demo: "Sample images" };
  const rows: [string, string][] = data
    ? [
        ["Writing model", data.demo_mode ? "Sample text, no live model" : data.model],
        ["Web research", data.demo_mode ? "Sample sources" : data.research_available ? "Available" : "Not set up"],
        ["Images", data.images_available && data.image_provider ? provider[data.image_provider] : "Not set up"],
        ["Limits", `${data.limits.max_active_per_workspace} at once, ${data.limits.blogs_per_day} a day`],
        ["Version", data.version],
      ]
    : [];
  return (
    <Group title="Server" text={<span className="break-all">{API_ORIGIN}</span>}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="font-semibold">
          {isFetching ? "Checking the connection" : isError ? "Not connected" : data ? "Connected" : "Checking the connection"}
        </p>
        <Button busy={isFetching} onClick={() => void refetch()}>
          Check again
        </Button>
      </div>
      {isError && !isFetching && <p className="mt-2 text-danger">{errorMessage(error)}</p>}
      {data && (
        <dl className="mt-4 border-t border-line">
          {rows.map(([term, value]) => (
            <div key={term} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-4 border-b border-line py-2.5">
              <dt className="text-lead">{term}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {data?.demo_mode && (
        <p className="mt-4 text-[0.9375rem] text-lead">Demo mode is on. Runs follow the real stages, but the text, sources and images are samples. Set a model key on the server to write real articles.</p>
      )}
    </Group>
  );
}
