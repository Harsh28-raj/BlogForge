import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { setTheme, useTheme } from "@/lib/preferences";

const NEXT = { system: "light", light: "dark", dark: "system" } as const;
const ICON = { system: Monitor, light: Sun, dark: Moon };
const NAME = { system: "same as device", light: "light", dark: "dark" };

export function ThemeToggle() {
  const theme = useTheme();
  const Icon = ICON[theme];
  const label = `Theme: ${NAME[theme]}. Switch to ${NAME[NEXT[theme]]}`;
  return (
    <Button variant="ghost" icon aria-label={label} title={label} onClick={() => setTheme(NEXT[theme])}>
      <Icon aria-hidden className="size-5" />
    </Button>
  );
}
