import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTheme } from "@/lib/preferences";
import { changeTheme } from "@/lib/view-transition";

const NEXT = { system: "light", light: "dark", dark: "system" } as const;
const ICON = { system: Monitor, light: Sun, dark: Moon };
const NAME = { system: "same as device", light: "light", dark: "dark" };

export function ThemeToggle() {
  const theme = useTheme();
  const Icon = ICON[theme];
  const label = `Theme: ${NAME[theme]}. Switch to ${NAME[NEXT[theme]]}`;
  return (
    <Button variant="ghost" icon aria-label={label} title={label} onClick={(event) => changeTheme(NEXT[theme], event.currentTarget)}>
      <Icon key={theme} aria-hidden className="stamp size-5" />
    </Button>
  );
}
