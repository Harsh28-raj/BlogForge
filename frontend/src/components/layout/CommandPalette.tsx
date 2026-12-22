import { useDeferredValue, useId, useState } from "react";
import type { KeyboardEvent } from "react";
import { ChartNoAxesColumn, FileText, LibraryBig, Monitor, Moon, PenLine, Search, Settings, Sun } from "lucide-react";
import { useNavigate } from "react-router";
import { Dialog } from "@/components/ui/Dialog";
import { useRecentBlogs } from "@/lib/api/queries";
import { cx } from "@/lib/cx";
import { STATUS_LABEL } from "@/lib/labels";
import { changeTheme } from "@/lib/view-transition";

interface Command {
  id: string;
  group: string;
  label: string;
  detail?: string;
  icon: typeof Search;
  run: () => void;
}

export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(0);
  const query = useDeferredValue(text.trim());
  const { data, isPlaceholderData } = useRecentBlogs(query, true);
  const listId = useId();

  const go = (to: string) => () => void navigate(to);
  const actions: Command[] = [
    { id: "new", group: "Actions", label: "Write a new blog", icon: PenLine, run: go("/app/new") },
    { id: "library", group: "Actions", label: "Open library", icon: LibraryBig, run: go("/app") },
    { id: "insights", group: "Actions", label: "Open insights", icon: ChartNoAxesColumn, run: go("/app/insights") },
    { id: "settings", group: "Actions", label: "Open settings", icon: Settings, run: go("/app/settings") },
    { id: "light", group: "Actions", label: "Use light theme", icon: Sun, run: () => changeTheme("light") },
    { id: "dark", group: "Actions", label: "Use dark theme", icon: Moon, run: () => changeTheme("dark") },
    { id: "system", group: "Actions", label: "Match device theme", icon: Monitor, run: () => changeTheme("system") },
  ];
  const needle = text.trim().toLowerCase();
  // While a search is in flight the list still holds older results. Enter must not open one of those.
  const fresh = !isPlaceholderData && query === text.trim();
  const found = (data?.items ?? []).filter((blog) => fresh || `${blog.title} ${blog.topic}`.toLowerCase().includes(needle));
  const blogs: Command[] = found.map((blog) => ({
    id: blog.id,
    group: "Blogs",
    label: blog.title || blog.topic,
    detail: STATUS_LABEL[blog.status],
    icon: FileText,
    run: go(`/app/blogs/${blog.id}`),
  }));
  const matches = actions.filter((a) => a.label.toLowerCase().includes(needle));
  const items: Command[] = needle ? [...blogs, ...matches] : [...matches, ...blogs];
  if (needle && items.length === 0)
    items.push({ id: "write", group: "Actions", label: `Write a blog about “${text.trim()}”`, icon: PenLine, run: go(`/app/new?topic=${encodeURIComponent(text.trim())}`) });
  const active = Math.min(cursor, items.length - 1);

  function select(command: Command | undefined) {
    if (!command) return;
    onClose();
    command.run();
  }
  function move(to: number) {
    const next = (to + items.length) % items.length;
    setCursor(next);
    document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") move(active + 1);
    else if (event.key === "ArrowUp") move(active - 1);
    else if (event.key === "Enter" && !event.nativeEvent.isComposing) select(items[active]);
    else return;
    event.preventDefault();
  }

  return (
    <Dialog open onClose={onClose} title="Search and commands" hideTitle className="max-w-xl">
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search aria-hidden className="size-5 text-lead" />
        <input
          // The palette exists to be typed into, and focus returns to the opener on close.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          role="combobox"
          aria-label="Search blogs and commands"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={`${listId}-${active}`}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder="Find a blog or a command"
          className="h-14 flex-1 bg-transparent text-lg outline-none placeholder:text-lead"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setCursor(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div id={listId} role="listbox" aria-label="Results" className="max-h-[min(26rem,60dvh)] overflow-y-auto p-2">
        {items.map((command, i) => {
          const Icon = command.icon;
          return (
            // Focus stays in the input; the combobox pattern handles the keyboard there.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
            <div
              key={command.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cx(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded px-3 py-2",
                i === active && "bg-slug",
                i > 0 && items[i - 1]?.group !== command.group && "mt-2 border-t border-line",
              )}
              onPointerMove={() => i !== active && setCursor(i)}
              onClick={() => select(command)}
            >
              <Icon aria-hidden className="size-4 shrink-0 text-lead" />
              <span className="min-w-0 flex-1 truncate">{command.label}</span>
              {command.detail && <span className="text-sm text-lead">{command.detail}</span>}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
